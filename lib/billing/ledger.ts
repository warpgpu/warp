// The credit ledger. Every balance change is one ledger row plus one update to
// accounts.balance_micro, in the same transaction. The ledger ref is unique, so
// a payment or a charge that is written twice fails instead of counting twice.
import type { Sql, Tx } from "@/lib/db";

export async function ensureAccount(sql: Sql | Tx, wallet: string): Promise<void> {
  await sql`INSERT INTO accounts (wallet) VALUES (${wallet}) ON CONFLICT (wallet) DO NOTHING`;
}

export async function balanceOf(sql: Sql | Tx, wallet: string): Promise<bigint> {
  const [row] = await sql<{ balance_micro: bigint }[]>`SELECT balance_micro FROM accounts WHERE wallet = ${wallet}`;
  return row?.balance_micro ?? 0n;
}

/**
 * Adds credit once. Returns false, and changes nothing, when `ref` was already
 * credited. Must run inside a transaction.
 */
export async function credit(tx: Tx, wallet: string, micro: bigint, kind: "topup" | "grant" | "adjust", ref: string, note?: string): Promise<boolean> {
  if (micro <= 0n) throw new Error("A credit must be positive.");
  await ensureAccount(tx, wallet);
  const inserted = await tx`
    INSERT INTO ledger (wallet, delta_micro, kind, ref, note)
    VALUES (${wallet}, ${micro.toString()}, ${kind}, ${ref}, ${note ?? null})
    ON CONFLICT (ref) DO NOTHING RETURNING id`;
  if (inserted.length === 0) return false;
  await tx`UPDATE accounts SET balance_micro = balance_micro + ${micro.toString()} WHERE wallet = ${wallet}`;
  return true;
}

/**
 * Takes up to `micro` from the account. Charges what the balance covers and
 * returns how much was actually taken. Locks the account row.
 */
export async function charge(tx: Tx, wallet: string, micro: bigint, ref: string, note?: string): Promise<bigint> {
  if (micro <= 0n) return 0n;
  const [acct] = await tx<{ balance_micro: bigint }[]>`SELECT balance_micro FROM accounts WHERE wallet = ${wallet} FOR UPDATE`;
  if (!acct) throw new Error(`No account for ${wallet}.`);
  const take = micro < acct.balance_micro ? micro : acct.balance_micro;
  if (take <= 0n) return 0n;
  const inserted = await tx`
    INSERT INTO ledger (wallet, delta_micro, kind, ref, note)
    VALUES (${wallet}, ${(-take).toString()}, 'charge', ${ref}, ${note ?? null})
    ON CONFLICT (ref) DO NOTHING RETURNING id`;
  if (inserted.length === 0) return 0n;
  await tx`UPDATE accounts SET balance_micro = balance_micro - ${take.toString()} WHERE wallet = ${wallet}`;
  return take;
}
