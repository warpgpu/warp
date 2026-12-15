"use client";
import { useMemo, useRef, useState } from "react";
import { useT } from "@/components/i18n";
import { MARKUP, type HistoryPoint } from "./shared";

const W = 760, H = 260, PL = 52, PR = 14, PT = 16, PB = 30;

/** Hourly price line with hover and touch tooltips. Prices shown are what a renter pays (Akash x1.25). */
export function PriceChart({ points, name, days }: { points: HistoryPoint[]; name: string; days: number }) {
  const t = useT();
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);

  const geo = useMemo(() => {
    const ys = points.map((p) => p.akashUsdPerHour * MARKUP);
    const xs = points.map((p) => new Date(p.at).getTime());
    let min = Math.min(...ys), max = Math.max(...ys);
    if (min === max) { min *= 0.95; max *= 1.05; }
    const pad = (max - min) * 0.12;
    min = Math.max(0, min - pad); max += pad;
    const x0 = xs[0], x1 = xs[xs.length - 1] === x0 ? x0 + 1 : xs[xs.length - 1];
    const sx = (x: number) => PL + ((x - x0) / (x1 - x0)) * (W - PL - PR);
    const sy = (y: number) => PT + (1 - (y - min) / (max - min)) * (H - PT - PB);
    const pts = points.map((_, i) => [sx(xs[i]), sy(ys[i])] as const);
    const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
    const ticks = [0, 0.5, 1].map((k) => min + (max - min) * k);
    const xticks = [0, 0.5, 1].map((k) => x0 + (x1 - x0) * k);
    return { ys, pts, line, ticks, xticks, sx, sy };
  }, [points]);

  const onMove = (clientX: number) => {
    const el = ref.current;
    if (!el || points.length === 0) return;
    const r = el.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * W;
    let best = 0;
    geo.pts.forEach(([px], i) => { if (Math.abs(px - x) < Math.abs(geo.pts[best][0] - x)) best = i; });
    setHover(best);
  };

  const fmtTime = (ms: number) => new Date(ms).toLocaleString(undefined, days <= 1 ? { hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric" });
  const h = hover != null ? points[hover] : null;

  return (
    <div className="mk-chart-wrap">
      <svg ref={ref} className="mk-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("gpu.chartLabel", { name, n: days })}
        onPointerMove={(e) => onMove(e.clientX)} onPointerDown={(e) => onMove(e.clientX)} onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="mk-chart-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#fc4f00" stopOpacity="0.4" />
            <stop offset="1" stopColor="#fc4f00" stopOpacity="0" />
          </linearGradient>
        </defs>
        {geo.ticks.map((v) => (
          <g key={v}>
            <line className="grid" x1={PL} x2={W - PR} y1={geo.sy(v)} y2={geo.sy(v)} />
            <text x={PL - 8} y={geo.sy(v) + 4} textAnchor="end">${v.toFixed(v < 1 ? 3 : 2)}</text>
          </g>
        ))}
        {geo.xticks.map((v, i) => (
          <text key={i} x={geo.sx(v)} y={H - 8} textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"}>{fmtTime(v)}</text>
        ))}
        <path d={`${geo.line}L${geo.pts[geo.pts.length - 1][0]},${H - PB}L${geo.pts[0][0]},${H - PB}Z`} fill="url(#mk-chart-fill)" />
        <path key={days} d={geo.line} fill="none" stroke="var(--orange-2)" strokeWidth="2" strokeLinejoin="round" pathLength={1} className="mk-spark-line" />
        {hover != null && (
          <g>
            <line x1={geo.pts[hover][0]} x2={geo.pts[hover][0]} y1={PT} y2={H - PB} stroke="rgba(242,241,237,.35)" strokeDasharray="3 4" />
            <circle cx={geo.pts[hover][0]} cy={geo.pts[hover][1]} r="5" fill="var(--bone)" stroke="var(--orange)" strokeWidth="2" />
          </g>
        )}
      </svg>
      {h && hover != null && (
        <div className="mk-tip" style={{ left: `${Math.min(88, Math.max(12, (geo.pts[hover][0] / W) * 100))}%` }} role="status">
          <strong className="num">${geo.ys[hover].toFixed(4)}</strong> <span className="muted">{t("gpu.perHour")}</span>
          <br /><span className="muted">{new Date(h.at).toLocaleString()}</span>
          <br /><span className="muted">{t("gpu.tipFree", { free: h.available, total: h.total })}</span>
        </div>
      )}
    </div>
  );
}
