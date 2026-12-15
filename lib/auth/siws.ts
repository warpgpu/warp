// Sign-In With Solana. The server issues a one-time nonce for a wallet,
// rebuilds the exact message it expects, and checks the wallet's ed25519
// signature over it. Nothing the client sends is trusted except the signature.
import nacl from "tweetnacl";
import bs58 from "bs58";
import { createHash, randomBytes } from "node:crypto";
import type { Sql } from "@/lib/db";
import { ensureAccount } from "@/lib/billing/ledger";

export const NONCE_TTL_MS = 10 * 60_000;
export const SESSION_DAYS = 30;

export function isWallet(s: unknown): s is string {
  if (typeof s !== "string" || s.length < 32 || s.length > 44) return false;
  try {
    return bs58.decode(s).length === 32;
  } catch {
    return false;
  }
}

export interface SignInFields {
  domain: string;
  wallet: string;
  uri: string;
  nonce: string;
  issuedAt: Date;
}

/** The exact text the wallet signs. Follows the Sign-In With Solana layout. */
export function signInMessage(f: SignInFields): string {
  return [
    `${f.domain} wants you to sign in with your Solana account:`,
    f.wallet,
    "",
    "Sign in to Warp. This sends no transaction and costs nothing.",
    "",
    `URI: ${f.uri}`,
    "Version: 1",
    "Chain ID: mainnet",
    `Nonce: ${f.nonce}`,
    `Issued At: ${f.issuedAt.toISOString()}`,
    `Expiration Time: ${new Date(f.issuedAt.getTime() + NONCE_TTL_MS).toISOString()}`,
  ].join("\n");
}

/** True when `signature` (base58) is the wallet's signature over `message`. */
export function verifySignature(wallet: string, message: string, signature: string): boolean {
  try {
    const sig = bs58.decode(signature);
    const key = bs58.decode(wallet);
    if (sig.length !== 64 || key.length !== 32) return false;
    return nacl.sign.detached.verify(new TextEncoder().encode(message), sig, key);
  } catch {
    return false;
  }
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Starts a sign-in: stores a nonce for the wallet and returns the message to sign. */
export async function startSignIn(sql: Sql, wallet: string, domain: string, uri: string, now = new Date()) {
  if (!isWallet(wallet)) throw new Error("That is not a Solana address.");
  const nonce = randomBytes(12).toString("hex");
  await sql`INSERT INTO nonces (nonce, wallet, issued_at) VALUES (${nonce}, ${wallet}, ${now})`;
  return { nonce, message: signInMessage({ domain, wallet, uri, nonce, issuedAt: now }) };
}

/**
 * Finishes a sign-in. Uses the nonce once, checks the signature against the
 * message the server built, and returns a new session token (only its hash is
 * stored). Throws with a plain reason when anything is off.
 */
export async function finishSignIn(sql: Sql, args: { wallet: string; nonce: string; signature: string; domain: string; uri: string }, now = new Date()) {
  if (!isWallet(args.wallet)) throw new Error("That is not a Solana address.");
  return sql.begin(async (tx) => {
    const [n] = await tx<{ wallet: string; issued_at: Date; used_at: Date | null }[]>`
      SELECT wallet, issued_at, used_at FROM nonces WHERE nonce = ${args.nonce} FOR UPDATE`;
    if (!n || n.wallet !== args.wallet) throw new Error("This sign-in request is unknown. Try again.");
    if (n.used_at) throw new Error("This sign-in request was already used. Try again.");
    if (now.getTime() - n.issued_at.getTime() > NONCE_TTL_MS) throw new Error("This sign-in request expired. Try again.");
    const message = signInMessage({ domain: args.domain, wallet: args.wallet, uri: args.uri, nonce: args.nonce, issuedAt: n.issued_at });
    if (!verifySignature(args.wallet, message, args.signature)) throw new Error("The signature doesn't match this wallet.");
    await tx`UPDATE nonces SET used_at = ${now} WHERE nonce = ${args.nonce}`;
    await ensureAccount(tx, args.wallet);
    const token = randomBytes(32).toString("base64url");
    const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
    await tx`INSERT INTO sessions (token_hash, wallet, expires_at) VALUES (${sha256(token)}, ${args.wallet}, ${expires})`;
    return { token, expires };
  }) as Promise<{ token: string; expires: Date }>;
}

/** The wallet behind a session cookie, or null. */
export async function walletForSession(sql: Sql, token: string | undefined | null, now = new Date()): Promise<string | null> {
  if (!token) return null;
  const [s] = await sql<{ wallet: string }[]>`
    SELECT wallet FROM sessions WHERE token_hash = ${sha256(token)} AND expires_at > ${now}`;
  return s?.wallet ?? null;
}

/** The wallet behind an API key ("warp_..."), or null. */
export async function walletForApiKey(sql: Sql, key: string | undefined | null): Promise<string | null> {
  if (!key || !key.startsWith("warp_")) return null;
  const [k] = await sql<{ wallet: string }[]>`
    SELECT wallet FROM api_keys WHERE key_hash = ${sha256(key)} AND revoked_at IS NULL`;
  return k?.wallet ?? null;
}

export async function createApiKey(sql: Sql, wallet: string, label: string) {
  const key = `warp_${randomBytes(24).toString("base64url")}`;
  await sql`INSERT INTO api_keys (key_hash, wallet, label, prefix) VALUES (${sha256(key)}, ${wallet}, ${label.slice(0, 40)}, ${key.slice(0, 10)})`;
  return key;
}
