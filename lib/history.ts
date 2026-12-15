// Price history (one point per card per hour) and each card's start record:
// how often a rental reached "running", and how long that took.
import type { Sql } from "@/lib/db";
import { market, type Card } from "@/lib/market/gpus";

export const HOUR_MS = 3_600_000;
export const MAX_HISTORY_DAYS = 90;

/** The start of the hour that holds `d`, in UTC. */
export function hourOf(d: Date): Date {
  return new Date(Math.floor(d.getTime() / HOUR_MS) * HOUR_MS);
}

/**
 * Writes one price point per card for the hour that holds `now`. Safe to call
 * on every sweep: a second call in the same hour writes nothing. Returns how
 * many rows were written.
 */
export async function recordPrices(sql: Sql, now = new Date(), getMarket: () => Promise<{ cards: Card[] }> = market): Promise<number> {
  const { cards } = await getMarket();
  if (cards.length === 0) return 0;
  const at = hourOf(now);
  const rows = await sql`
    INSERT INTO price_points (gpu_key, at, list_micro, available, total)
    SELECT * FROM unnest(
      ${cards.map((c) => c.key)}::text[],
      ${cards.map(() => at.toISOString())}::timestamptz[],
      ${cards.map((c) => c.listMicroPerHour.toString())}::bigint[],
      ${cards.map((c) => c.available)}::int[],
      ${cards.map((c) => c.total)}::int[])
    ON CONFLICT (gpu_key, at) DO NOTHING
    RETURNING gpu_key`;
  return rows.length;
}

export interface PricePoint {
  at: Date;
  listMicro: bigint;
  available: number;
  total: number;
}

/** A card's hourly points for the last `days` days (1 to 90), oldest first. */
export async function historyFor(sql: Sql, key: string, days: number, now = new Date()): Promise<PricePoint[]> {
  const d = Math.min(MAX_HISTORY_DAYS, Math.max(1, Math.floor(Number(days) || 7)));
  const since = new Date(now.getTime() - d * 86_400_000);
  const rows = await sql<{ at: Date; list_micro: bigint; available: number; total: number }[]>`
    SELECT at, list_micro, available, total FROM price_points
    WHERE gpu_key = ${key} AND at >= ${since} ORDER BY at`;
  return rows.map((r) => ({ at: r.at, listMicro: r.list_micro, available: r.available, total: r.total }));
}

export interface StartNumbers {
  starts: number; // rentals that left "starting" (reached running, failed, or were stopped)
  ready: number; // rentals that reached "running"
  medianSecondsToReady: number | null;
}

export type StartRecord = Record<string, { real: StartNumbers; dry: StartNumbers }>;

const empty = (): StartNumbers => ({ starts: 0, ready: 0, medianSecondsToReady: null });

/**
 * Per card ("a100/80Gi"): how many rentals left "starting", how many reached
 * "running", and the median time from order to ready. Real rentals and dry
 * runs are counted apart; dry runs say nothing about Akash providers.
 */
export async function startRecord(sql: Sql): Promise<StartRecord> {
  const rows = await sql<{ key: string; dry: boolean; starts: number; ready: number; median: number | null }[]>`
    SELECT gpu_model || '/' || coalesce(gpu_ram, '') AS key, dry,
      count(*)::int AS starts,
      count(ready_at)::int AS ready,
      (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM ready_at - created_at))
        FILTER (WHERE ready_at IS NOT NULL))::float8 AS median
    FROM machines
    WHERE status <> 'starting'
    GROUP BY 1, 2`;
  const out: StartRecord = {};
  for (const r of rows) {
    out[r.key] ??= { real: empty(), dry: empty() };
    out[r.key][r.dry ? "dry" : "real"] = {
      starts: r.starts,
      ready: r.ready,
      medianSecondsToReady: r.median == null ? null : Math.round(r.median),
    };
  }
  return out;
}
