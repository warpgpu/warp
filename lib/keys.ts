// API keys for agents and scripts. The key is shown once; only its hash is kept.
import type { Sql } from "@/lib/db";
import { createApiKey } from "@/lib/auth/siws";
import { UserError } from "@/lib/machines";

export const MAX_KEYS = 10;

export async function newKey(sql: Sql, wallet: string, label: unknown): Promise<{ key: string; prefix: string; label: string }> {
  const name = typeof label === "string" && label.trim() ? label.trim().slice(0, 40) : "API key";
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM api_keys WHERE wallet = ${wallet} AND revoked_at IS NULL`;
  if (n >= MAX_KEYS) throw new UserError(`You can have ${MAX_KEYS} keys. Delete one first.`);
  const key = await createApiKey(sql, wallet, name);
  return { key, prefix: key.slice(0, 10), label: name };
}

export async function listKeys(sql: Sql, wallet: string) {
  return sql<{ prefix: string; label: string; created_at: Date }[]>`
    SELECT prefix, label, created_at FROM api_keys WHERE wallet = ${wallet} AND revoked_at IS NULL ORDER BY created_at DESC`;
}

/** Revokes the wallet's live keys with this prefix. Throws when there is none. */
export async function revokeKey(sql: Sql, wallet: string, prefix: string, now = new Date()): Promise<number> {
  const rows = await sql`
    UPDATE api_keys SET revoked_at = ${now} WHERE wallet = ${wallet} AND prefix = ${prefix} AND revoked_at IS NULL RETURNING prefix`;
  if (rows.length === 0) throw new UserError("No live key with that prefix on this account.");
  return rows.length;
}
