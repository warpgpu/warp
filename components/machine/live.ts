"use client";
// The client-side cost clock. Display only: the server's spentMicro from each
// poll is the truth, and the screen never shows less than it.
import { useCallback, useEffect, useRef, useState } from "react";
import type { MachineView } from "@/components/useAccount";

export type Machine = MachineView;

/** Micro-dollars spent at `nowMs` (server clock), never below the server value or above the spend cap. */
export function liveSpent(m: Machine, nowMs: number): bigint {
  const server = BigInt(m.spentMicro ?? "0");
  if (m.status !== "running" || !m.readyAt) return server;
  const ms = Math.max(0, Math.floor(nowMs - Date.parse(m.readyAt)));
  let est = (BigInt(ms) * BigInt(m.microPerHour)) / 3_600_000n;
  if (m.capMicro != null && est > BigInt(m.capMicro)) est = BigInt(m.capMicro);
  return est > server ? est : server;
}

/** Seconds a machine has run (to its stop, or to now). */
export function runSeconds(m: Machine, nowMs: number): number {
  if (!m.readyAt) return 0;
  const end = m.stoppedAt ? Date.parse(m.stoppedAt) : nowMs;
  return Math.max(0, (end - Date.parse(m.readyAt)) / 1000);
}

/** Per-second price in micro-dollars, as a string for formatMicro. */
export const perSecondMicro = (m: Machine) => (Number(m.microPerHour) / 3600).toString();

/**
 * One machine from the API, polled every 3 s while it starts and every 15 s
 * while it runs. `offset` is server time minus client time, so the clock
 * ticks on the server's time.
 */
export function useMachine(id: string) {
  const [machine, setMachine] = useState<Machine | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [offset, setOffset] = useState(0);
  const live = useRef(true);

  const load = useCallback(async () => {
    try {
      const t0 = Date.now();
      const r = await fetch(`/api/machines/${encodeURIComponent(id)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!live.current) return;
      if (!r.ok) {
        setError({ status: r.status, message: j.error ?? `Request failed (${r.status}).` });
        return;
      }
      const t1 = Date.now();
      if (j.now) setOffset(Date.parse(j.now) - (t0 + t1) / 2);
      setMachine(j.machine);
      setError(null);
    } catch (e) {
      if (live.current) setError({ status: 0, message: e instanceof Error ? e.message : String(e) });
    }
  }, [id]);

  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, [load]);

  const status = machine?.status;
  useEffect(() => {
    const ms = status === "starting" ? 3000 : status === "running" ? 15000 : null;
    if (ms == null) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await load();
      if (!stop) timer = setTimeout(tick, ms);
    };
    timer = setTimeout(tick, ms);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [status, load]);

  return { machine, error, offset, reload: load, setMachine };
}
