// Per-second billing for running machines.
//
// A machine's bill is always recomputed from scratch: everything owed from
// ready_at up to now (or up to its time limit), minus what was already taken.
// That makes billing safe to run as often as we like, from the sweep, from a
// page load and from a stop, in any order.
import type { Sql, Tx } from "@/lib/db";
import { owedFor } from "@/lib/money";
import { charge } from "./ledger";

export interface MachineRow {
  id: string;
  wallet: string;
  status: string;
  micro_per_hour: bigint;
  ready_at: Date | null;
  stopped_at: Date | null;
  cap_seconds: number | null;
  cap_micro: bigint | null;
  spent_micro: bigint;
}

export type BillResult = {
  charged: bigint; // taken in this call
  spent: bigint; // taken over the whole rental
  stopReason: null | "credit" | "time" | "spend";
};

/** The moment billing must end for this machine, given its limits. */
export function billingEnd(m: MachineRow, now: Date): Date {
  let end = m.stopped_at && m.stopped_at < now ? m.stopped_at : now;
  if (m.ready_at && m.cap_seconds != null) {
    const capEnd = new Date(m.ready_at.getTime() + m.cap_seconds * 1000);
    if (capEnd < end) end = capEnd;
  }
  return end;
}

/** Pure part of billing: what is due now, and why the machine should stop, if it should. */
export function due(m: MachineRow, now: Date): { owed: bigint; due: bigint; stop: BillResult["stopReason"] } {
  if (!m.ready_at) return { owed: 0n, due: 0n, stop: null };
  const end = billingEnd(m, now);
  let owed = owedFor(m.micro_per_hour, m.ready_at, end);
  let stop: BillResult["stopReason"] = null;
  if (m.cap_micro != null && owed >= m.cap_micro) {
    owed = m.cap_micro;
    stop = "spend";
  }
  if (m.cap_seconds != null && end.getTime() < now.getTime()) stop = stop ?? "time";
  const d = owed > m.spent_micro ? owed - m.spent_micro : 0n;
  return { owed, due: d, stop };
}

/** Bills one machine up to `now` inside `tx`. The caller holds the row lock. */
export async function billLocked(tx: Tx, m: MachineRow, now: Date): Promise<BillResult> {
  const d = due(m, now);
  let taken = 0n;
  if (d.due > 0n) {
    // The ref names the total owed, so a retry of the same bill can never charge twice.
    taken = await charge(tx, m.wallet, d.due, `charge:${m.id}:${d.owed}`, `GPU time on ${m.id}`);
    if (taken > 0n) await tx`UPDATE machines SET spent_micro = spent_micro + ${taken.toString()} WHERE id = ${m.id}`;
  }
  const spent = m.spent_micro + taken;
  const stopReason = taken < d.due ? "credit" : d.stop;
  return { charged: taken, spent, stopReason };
}

/** Bills a machine by id. Returns null when it is not running. */
export async function bill(sql: Sql, id: string, now = new Date()): Promise<BillResult | null> {
  return sql.begin(async (tx) => {
    const [m] = await tx<MachineRow[]>`
      SELECT id, wallet, status, micro_per_hour, ready_at, stopped_at, cap_seconds, cap_micro, spent_micro
      FROM machines WHERE id = ${id} FOR UPDATE`;
    if (!m || m.status !== "running") return null;
    return billLocked(tx, m, now);
  }) as Promise<BillResult | null>;
}

/**
 * Stops billing a machine: bills it up to `now` and marks it stopped, in one
 * transaction. Returns the final spend, or null when it was not running or
 * starting. Closing the rental on Akash happens after, outside the transaction.
 */
export async function stopBilling(sql: Sql, id: string, note: string | null, now = new Date(), wallet?: string): Promise<{ spent: bigint; wasRunning: boolean } | null> {
  return sql.begin(async (tx) => {
    const [m] = await tx<MachineRow[]>`
      SELECT id, wallet, status, micro_per_hour, ready_at, stopped_at, cap_seconds, cap_micro, spent_micro
      FROM machines WHERE id = ${id} FOR UPDATE`;
    if (!m || (m.status !== "running" && m.status !== "starting")) return null;
    if (wallet && m.wallet !== wallet) return null;
    let spent = m.spent_micro;
    if (m.status === "running") spent = (await billLocked(tx, m, now)).spent;
    // A time limit that passed before now ends the bill at the limit, not now.
    const end = m.status === "running" ? billingEnd(m, now) : now;
    await tx`UPDATE machines SET status = 'stopped', stopped_at = ${end}, note = coalesce(${note}, note) WHERE id = ${id}`;
    return { spent, wasRunning: m.status === "running" };
  }) as Promise<{ spent: bigint; wasRunning: boolean } | null>;
}
