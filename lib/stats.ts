// Public numbers: the live board and the status page. No wallet ever leaves
// this file. Dry runs (a billing clock with no real GPU) and real rentals are
// always counted apart and labelled.
import type { Sql } from "@/lib/db";
import { config, type LaunchMode } from "@/lib/config";
import { market } from "@/lib/market/gpus";

export interface BoardNumbers {
  runningNow: { card: string; count: number }[];
  runningTotal: number;
  gpuSecondsBilled: number;
  rentals: number; // rentals that reached "running"
  shortestFinishedSeconds: number | null;
}

export interface LiveBoard {
  real: BoardNumbers & { label: string };
  dry: BoardNumbers & { label: string };
  at: Date;
}

export async function liveBoard(sql: Sql, now = new Date()): Promise<LiveBoard> {
  const running = await sql<{ card: string; dry: boolean; n: number }[]>`
    SELECT gpu_model || '/' || coalesce(gpu_ram, '') AS card, dry, count(*)::int AS n
    FROM machines WHERE status = 'running' GROUP BY 1, 2 ORDER BY 3 DESC, 1`;
  // Billed seconds come from what was charged: spent / price per hour.
  const totals = await sql<{ dry: boolean; seconds: number; rentals: number; shortest: number | null }[]>`
    SELECT dry,
      coalesce(sum(spent_micro::numeric * 3600 / micro_per_hour), 0)::float8 AS seconds,
      count(ready_at)::int AS rentals,
      min(extract(epoch FROM stopped_at - ready_at)) FILTER (WHERE status = 'stopped' AND ready_at IS NOT NULL AND stopped_at IS NOT NULL)::float8 AS shortest
    FROM machines GROUP BY dry`;
  const make = (dry: boolean): BoardNumbers => {
    const t = totals.find((r) => r.dry === dry);
    const live = running.filter((r) => r.dry === dry).map((r) => ({ card: r.card, count: r.n }));
    return {
      runningNow: live,
      runningTotal: live.reduce((s, r) => s + r.count, 0),
      gpuSecondsBilled: Math.floor(t?.seconds ?? 0),
      rentals: t?.rentals ?? 0,
      shortestFinishedSeconds: t?.shortest == null ? null : Math.round(t.shortest * 1000) / 1000,
    };
  };
  return {
    real: { label: "Real rentals (real GPUs, real money)", ...make(false) },
    dry: { label: "Dry runs (billing clock with test credit, no real GPU)", ...make(true) },
    at: now,
  };
}

export interface Status {
  mode: LaunchMode;
  lastChargeAt: Date | null; // newest per-second charge written by billing
  lastPricePointAt: Date | null; // newest hourly price point written by the sweep
  akashFeed: { reachable: boolean; error: string | null };
  treasury: string | null;
  at: Date;
}

export async function status(sql: Sql, now = new Date(), getMarket: () => Promise<unknown> = market): Promise<Status> {
  const [[c], [p]] = await Promise.all([
    sql<{ at: Date | null }[]>`SELECT max(at) AS at FROM ledger WHERE kind = 'charge'`,
    sql<{ at: Date | null }[]>`SELECT max(at) AS at FROM price_points`,
  ]);
  let akashFeed: Status["akashFeed"];
  try {
    await getMarket();
    akashFeed = { reachable: true, error: null };
  } catch (e) {
    akashFeed = { reachable: false, error: e instanceof Error ? e.message : "The Akash price feed did not answer." };
  }
  return { mode: config.mode, lastChargeAt: c?.at ?? null, lastPricePointAt: p?.at ?? null, akashFeed, treasury: config.treasury || null, at: now };
}
