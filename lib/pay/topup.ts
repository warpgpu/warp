// Top-up orders: create one with a fresh reference key, then find and credit
// the matching transaction exactly once.
import { Connection, Keypair, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { randomBytes } from "node:crypto";
import type { Sql } from "@/lib/db";
import { config } from "@/lib/config";
import { credit } from "@/lib/billing/ledger";
import { solCreditMicro, usdcCreditMicro, verifyTopup, type TxLike } from "./verify";
import { solUsdAt, solUsdNow } from "./solprice";

export interface TopupRow {
  id: string;
  wallet: string;
  reference: string;
  token: "SOL" | "USDC";
  amount_atoms: bigint;
  status: "open" | "credited" | "expired";
  signature: string | null;
  credit_micro: bigint | null;
  created_at: Date;
}

const OPEN_FOR_MS = 60 * 60_000;

/** Creates a top-up order. For SOL, the lamports are quoted at today's price; the credit uses the price when it lands. */
export async function createTopup(sql: Sql, wallet: string, token: "SOL" | "USDC", usd: number, priceNow?: number) {
  if (!config.treasury) throw new Error("Top-ups are not open yet: the treasury is not set.");
  if (!(usd >= config.minTopupUsd && usd <= config.maxTopupUsd)) throw new Error(`Top up between $${config.minTopupUsd} and $${config.maxTopupUsd}.`);
  let atoms: bigint;
  if (token === "USDC") atoms = BigInt(Math.round(usd * 1_000_000));
  else {
    const p = priceNow ?? (await solUsdNow(config.solanaRpc));
    atoms = BigInt(Math.ceil((usd / p) * 1e9));
  }
  const id = `t_${randomBytes(8).toString("hex")}`;
  const reference = Keypair.generate().publicKey.toBase58();
  await sql`INSERT INTO topups (id, wallet, reference, token, amount_atoms) VALUES (${id}, ${wallet}, ${reference}, ${token}, ${atoms.toString()})`;
  return { id, reference, token, amountAtoms: atoms, treasury: config.treasury, usdcMint: config.usdcMint };
}

export type CheckResult =
  | { status: "credited"; creditMicro: bigint; signature: string; already: boolean }
  | { status: "waiting"; reason: string }
  | { status: "expired" };

/**
 * Looks for the order's transaction on chain and credits it once.
 * `fetchTxs` is injectable for tests.
 */
export async function checkTopup(
  sql: Sql,
  id: string,
  deps: {
    findTxs?: (reference: string) => Promise<{ signature: string; tx: TxLike | null }[]>;
    priceAt?: (blockTime: number) => Promise<{ price: number; source: string }>;
  } = {},
): Promise<CheckResult> {
  const [t] = await sql<TopupRow[]>`SELECT * FROM topups WHERE id = ${id}`;
  if (!t) throw new Error("Unknown top-up.");
  if (t.status === "credited") return { status: "credited", creditMicro: t.credit_micro!, signature: t.signature!, already: true };

  const findTxs = deps.findTxs ?? chainFinder(config.solanaRpc);
  const candidates = await findTxs(t.reference);
  let reason = "No payment with this reference has landed yet.";
  for (const c of candidates) {
    if (!c.tx) continue;
    const v = verifyTopup(c.tx, { token: t.token, reference: t.reference, treasury: config.treasury, payer: t.wallet, minAtoms: t.amount_atoms, usdcMint: config.usdcMint });
    if (!v.ok) {
      reason = v.reason;
      continue;
    }
    let creditMicro: bigint;
    let solUsd: number | null = null;
    if (t.token === "USDC") creditMicro = usdcCreditMicro(v.atoms);
    else {
      if (!c.tx.blockTime) return { status: "waiting", reason: "The payment has no block time yet." };
      const p = await (deps.priceAt ?? ((bt: number) => solUsdAt(bt, config.solanaRpc)))(c.tx.blockTime);
      solUsd = p.price;
      creditMicro = solCreditMicro(v.atoms, p.price);
    }
    const done = await sql.begin(async (tx) => {
      // Only an open order can be credited, and only with a signature never used before.
      const upd = await tx`
        UPDATE topups SET status = 'credited', signature = ${c.signature}, credit_micro = ${creditMicro.toString()},
          sol_usd = ${solUsd}, credited_at = now()
        WHERE id = ${t.id} AND status IN ('open', 'expired')
          AND NOT EXISTS (SELECT 1 FROM topups WHERE signature = ${c.signature})
        RETURNING id`;
      if (upd.length === 0) return false;
      const ok = await credit(tx, t.wallet, creditMicro, "topup", `topup:${c.signature}`, `${t.token} top-up ${t.id}`);
      if (!ok) throw new Error("This transaction was already credited.");
      return true;
    });
    if (done) return { status: "credited", creditMicro, signature: c.signature, already: false };
    reason = "This transaction was already used for another top-up.";
  }
  if (Date.now() - t.created_at.getTime() > OPEN_FOR_MS && candidates.length === 0) {
    await sql`UPDATE topups SET status = 'expired' WHERE id = ${t.id} AND status = 'open'`;
    return { status: "expired" };
  }
  return { status: "waiting", reason };
}

/** Finds confirmed transactions that include the reference key. */
export function chainFinder(rpc: string) {
  const conn = new Connection(rpc, "confirmed");
  return async (reference: string) => {
    const sigs = await conn.getSignaturesForAddress(new PublicKey(reference), { limit: 10 }, "confirmed");
    const out: { signature: string; tx: TxLike | null }[] = [];
    for (const s of sigs) {
      if (s.err) continue;
      const tx = (await conn.getParsedTransaction(s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 })) as ParsedTransactionWithMeta | null;
      out.push({ signature: s.signature, tx: tx as unknown as TxLike | null });
    }
    return out;
  };
}
