"use client";
// Shared pieces for the market and public pages: API types, a polling hook,
// rolling numbers, a sparkline, and the quiet tunnel backdrop.
import { useEffect, useRef, useState } from "react";
import "./market.css";

export interface StartNumbers { starts: number; ready: number; medianSecondsToReady: number | null }
export interface GpuCard {
  key: string; name: string; model: string; memoryGb: number; interface: string;
  available: number; total: number; usdPerHour: number; usdPerSecond: number;
  holderUsdPerHour: number; akashUsdPerHour: number;
  startRecord: { real: StartNumbers; dry: StartNumbers };
}
export interface GpusResponse { cards: GpuCard[]; totals: { total: number; available: number }; at: string }
export interface HistoryPoint { at: string; akashUsdPerHour: number; available: number; total: number }
export type JobKind = "images" | "audio" | "tokens" | "finetune";
export const JOB_KINDS: JobKind[] = ["images", "audio", "tokens", "finetune"];
export const JOB_DEFAULTS: Record<JobKind, number> = { images: 1000, audio: 10, tokens: 10, finetune: 2000 };
export interface Estimate { seconds: number; usd: number; fits: boolean }

/** The history feed stores the Akash list price; renters pay it plus 25%. Display only. */
export const MARKUP = 1.25;

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(path, { cache: "no-store", signal });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `Request failed (${r.status}).`);
  return j as T;
}

/** Fetches `path` now and every `everyMs`. Keeps the last good data when a refresh fails. */
export function usePoll<T>(path: string | null, everyMs: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    const ctl = new AbortController();
    setLoading(true);
    const run = async () => {
      try {
        const j = await getJson<T>(path, ctl.signal);
        if (!alive) return;
        setData(j);
        setError(null);
      } catch (e) {
        if (!alive || ctl.signal.aborted) return;
        setError(e instanceof Error ? e.message : "Request failed.");
      } finally {
        if (alive) setLoading(false);
      }
    };
    run();
    const id = setInterval(run, everyMs);
    return () => { alive = false; ctl.abort(); clearInterval(id); };
  }, [path, everyMs]);
  return { data, error, loading };
}

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** A number that rolls from its old value to its new one. */
export function Roll({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const [bump, setBump] = useState(false);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    if (reducedMotion()) { setShown(value); from.current = value; return; }
    setBump(true);
    const t0 = performance.now();
    const dur = 700;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(start + (value - start) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
      else { from.current = value; setBump(false); }
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = value; };
  }, [value]);
  return <span className={`roll num${bump ? " mk-bump" : ""}${className ? " " + className : ""}`}>{format(shown)}</span>;
}

export const usd = (n: number, d = 2) => `$${n.toFixed(d)}`;
export const usdSec = (n: number) => `$${n.toFixed(6)}`;
export const int = (n: number) => Math.round(n).toLocaleString("en-US");

/** A small 7-day line. `points` are prices already in the renter's dollars. */
export function Sparkline({ points, label }: { points: number[]; label: string }) {
  const w = 120, h = 34;
  if (points.length < 2) return null;
  const min = Math.min(...points), max = Math.max(...points);
  const span = max - min || 1;
  const xy = points.map((p, i) => [(i / (points.length - 1)) * w, h - 3 - ((p - min) / span) * (h - 6)] as const);
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  const up = points[points.length - 1] >= points[0];
  return (
    <svg className="mk-spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={label}>
      <path d={`${d}L${w},${h}L0,${h}Z`} fill="url(#mk-spark-fill)" opacity="0.5" />
      <path d={d} fill="none" stroke={up ? "var(--orange-2)" : "var(--fog)"} strokeWidth="1.6" strokeLinejoin="round" pathLength={1} className="mk-spark-line" />
      <defs>
        <linearGradient id="mk-spark-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fc4f00" stopOpacity="0.45" />
          <stop offset="1" stopColor="#fc4f00" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/**
 * The quiet tunnel behind non-home pages: slow streaks that run toward a far
 * glow. CSS only. Swap for components/tunnel/TunnelBackdrop.tsx once it exists.
 */
export function Backdrop() {
  return (
    <div className="mk-backdrop" aria-hidden="true">
      <div className="mk-tunnel">
        {Array.from({ length: 18 }, (_, i) => (
          <span key={i} style={{ ["--a" as string]: `${i * 20}deg`, ["--d" as string]: `${(i % 6) * 0.9}s` }} />
        ))}
      </div>
    </div>
  );
}

/** Copy text to the clipboard and say so for two seconds. */
export function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = async (s: string) => {
    try {
      await navigator.clipboard.writeText(s);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* the address stays on screen to select by hand */ }
  };
  return { copied, copy };
}

export function ago(iso: string | null, now = Date.now()): string | null {
  if (!iso) return null;
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} d`;
}

/** The page heading block. Keys come from the page's own area. */
export function Head({ kicker, title, sub }: { kicker: string; title: string; sub?: string }) {
  return (
    <header className="page-head">
      <span className="mk-kicker mk-in">{kicker}</span>
      <h1 className="warp-in">{title}</h1>
      {sub && <p className="mk-sub mk-in" style={{ ["--i" as string]: 2 }}>{sub}</p>}
    </header>
  );
}
