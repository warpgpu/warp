import { afterAll, beforeAll, describe, expect, it } from "vitest";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { finishSignIn, startSignIn, verifySignature, walletForSession, signInMessage, createApiKey, walletForApiKey } from "@/lib/auth/siws";
import type { Sql } from "@/lib/db";
import { testDb } from "./helpers";

const kp = nacl.sign.keyPair();
const wallet = bs58.encode(kp.publicKey);
const sign = (m: string) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(m), kp.secretKey));
const site = { domain: "warp.test", uri: "https://warp.test" };

let sql: Sql;
beforeAll(async () => {
  sql = await testDb();
});
afterAll(async () => sql.end());

describe("Sign-In With Solana", () => {
  it("checks an ed25519 signature against the wallet", () => {
    const m = "hello";
    expect(verifySignature(wallet, m, sign(m))).toBe(true);
    expect(verifySignature(wallet, "hellO", sign(m))).toBe(false);
    const other = bs58.encode(nacl.sign.keyPair().publicKey);
    expect(verifySignature(other, m, sign(m))).toBe(false);
    expect(verifySignature(wallet, m, "not-base58-!!")).toBe(false);
  });

  it("signs in once with the server's message and opens a session", async () => {
    const { nonce, message } = await startSignIn(sql, wallet, site.domain, site.uri);
    expect(message).toContain(wallet);
    expect(message).toContain(`Nonce: ${nonce}`);
    const { token } = await finishSignIn(sql, { wallet, nonce, signature: sign(message), ...site });
    expect(await walletForSession(sql, token)).toBe(wallet);
    // The same nonce can't be used twice.
    await expect(finishSignIn(sql, { wallet, nonce, signature: sign(message), ...site })).rejects.toThrow(/already used/);
  });

  it("refuses a signature over a different message", async () => {
    const { nonce } = await startSignIn(sql, wallet, site.domain, site.uri);
    const forged = signInMessage({ domain: "evil.test", wallet, uri: "https://evil.test", nonce, issuedAt: new Date() });
    await expect(finishSignIn(sql, { wallet, nonce, signature: sign(forged), ...site })).rejects.toThrow(/doesn't match/);
  });

  it("refuses another wallet's nonce and an expired nonce", async () => {
    const { nonce, message } = await startSignIn(sql, wallet, site.domain, site.uri, new Date(Date.now() - 11 * 60_000));
    await expect(finishSignIn(sql, { wallet, nonce, signature: sign(message), ...site })).rejects.toThrow(/expired/);
    const other = nacl.sign.keyPair();
    const otherWallet = bs58.encode(other.publicKey);
    const mine = await startSignIn(sql, wallet, site.domain, site.uri);
    await expect(finishSignIn(sql, { wallet: otherWallet, nonce: mine.nonce, signature: sign(mine.message), ...site })).rejects.toThrow(/unknown/);
  });

  it("rejects garbage tokens and resolves API keys", async () => {
    expect(await walletForSession(sql, "nope")).toBeNull();
    const key = await createApiKey(sql, wallet, "agent");
    expect(await walletForApiKey(sql, key)).toBe(wallet);
    expect(await walletForApiKey(sql, key + "x")).toBeNull();
  });
});
