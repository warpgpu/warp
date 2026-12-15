"use client";
// Live market from GET /api/gpus, refreshed every minute.
import { useCallback, useEffect, useState } from "react";

export interface GpuCard {
  key: string;
  name: string;
  model: string;
  memoryGb: number;
  interface: string;
  available: number;
  total: number;
  usdPerHour: number;
  usdPerSecond: number;
  holderUsdPerHour: number;
  akashUsdPerHour: number;
}
export interface GpuMarket {
  cards: GpuCard[];
  totals: { total: number; available: number };
  at: string;
}

/** The feed can list one card key twice (two Akash rows). Merge them so a key means one card. */
function merge(cards: GpuCard[]): GpuCard[] {
  const out = new Map<string, GpuCard>();
  for (const c of cards) {
    const had = out.get(c.key);
    if (had) out.set(c.key, { ...had, available: had.available + c.available, total: had.total + c.total });
    else out.set(c.key, { ...c });
  }
  return [...out.values()];
}

export function useGpus(refreshMs = 60_000, enabled = true) {
  const [data, setData] = useState<GpuMarket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/gpus", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((j as { error?: string }).error ?? `Request failed (${r.status}).`);
      const m = j as GpuMarket;
      setData({ ...m, cards: merge(m.cards) });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    if (!enabled) return;
    void load();
    const id = setInterval(() => void load(), refreshMs);
    return () => clearInterval(id);
  }, [load, refreshMs, enabled]);
  return { data, error, reload: load };
}
