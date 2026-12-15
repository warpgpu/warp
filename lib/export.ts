// CSV exports of a wallet's rentals and its credit ledger (RFC 4180 quoting).
import type { Sql } from "@/lib/db";

/** One CSV cell: quoted when it holds a comma, a quote, a line break or edge spaces. */
export function csvCell(v: unknown): string {
  if (v == null) return "";
  const s = v instanceof Date ? v.toISOString() : String(v);
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Micro-dollars as a plain decimal dollar string with 6 places: -1500 -> "-0.001500". */
export function microToUsd(micro: bigint): string {
  const neg = micro < 0n;
  const a = neg ? -micro : micro;
  return `${neg ? "-" : ""}${a / 1_000_000n}.${(a % 1_000_000n).toString().padStart(6, "0")}`;
}

export async function rentalsCsv(sql: Sql, wallet: string): Promise<string> {
  const rows = await sql<{
    id: string; gpu_model: string; gpu_ram: string | null; setup: string; dry: boolean; created_at: Date;
    ready_at: Date | null; stopped_at: Date | null; spent_micro: bigint; micro_per_hour: bigint; note: string | null;
  }[]>`
    SELECT id, gpu_model, gpu_ram, setup, dry, created_at, ready_at, stopped_at, spent_micro, micro_per_hour, note
    FROM machines WHERE wallet = ${wallet} ORDER BY created_at`;
  return toCsv(
    ["id", "card", "setup", "started", "ready", "stopped", "seconds_billed", "usd_spent", "dry_run", "note"],
    rows.map((m) => [
      m.id, m.gpu_ram ? `${m.gpu_model}/${m.gpu_ram}` : m.gpu_model, m.setup, m.created_at, m.ready_at, m.stopped_at,
      // Billed seconds from what was charged, to the millisecond.
      (Number((m.spent_micro * 3_600_000n) / m.micro_per_hour) / 1000).toFixed(3),
      microToUsd(m.spent_micro), m.dry ? "yes" : "no", m.note,
    ]),
  );
}

export async function ledgerCsv(sql: Sql, wallet: string): Promise<string> {
  const rows = await sql<{ id: bigint; at: Date; kind: string; delta_micro: bigint; ref: string; note: string | null }[]>`
    SELECT id, at, kind, delta_micro, ref, note FROM ledger WHERE wallet = ${wallet} ORDER BY at, id`;
  return toCsv(
    ["id", "at", "kind", "usd", "ref", "note"],
    rows.map((r) => [r.id, r.at, r.kind, microToUsd(r.delta_micro), r.ref, r.note]),
  );
}
