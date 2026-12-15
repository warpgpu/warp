"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useT } from "@/components/i18n";
import { ago, getJson, int, MARKUP, Roll, Sparkline, usd, usdSec, usePoll, type GpuCard, type GpusResponse, type HistoryPoint } from "./shared";

type SortKey = "name" | "memory" | "perSecond" | "perHour" | "holder" | "free" | "starts";
const MEMORY_STEPS = [0, 16, 24, 40, 48, 80, 96, 141];

function sortValue(c: GpuCard, k: SortKey): number | string {
  switch (k) {
    case "name": return c.name;
    case "memory": return c.memoryGb;
    case "perSecond": case "perHour": return c.usdPerHour;
    case "holder": return c.holderUsdPerHour;
    case "free": return c.available;
    case "starts": return c.startRecord.real.ready;
  }
}

export function MarketBoard() {
  const t = useT();
  const router = useRouter();
  const { data, error, loading } = usePoll<GpusResponse>("/api/gpus", 60_000);
  const [q, setQ] = useState("");
  const [minMem, setMinMem] = useState(0);
  const [onlyFree, setOnlyFree] = useState(false);
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: "memory", dir: -1 });
  const [picked, setPicked] = useState<string[]>([]);
  const [history, setHistory] = useState<Record<string, number[]>>({});
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(id); }, []);

  // 7-day lines: one request per card, fetched once per 10 minutes (points are hourly).
  const keys = useMemo(() => [...new Set((data?.cards ?? []).map((c) => c.key))].join(","), [data]);
  useEffect(() => {
    if (!keys) return;
    let alive = true;
    const load = () => Promise.all(keys.split(",").map(async (k) => {
      try {
        const r = await getJson<{ points: HistoryPoint[] }>(`/api/gpus/history?key=${encodeURIComponent(k)}&days=7`);
        return [k, r.points.map((p) => p.akashUsdPerHour * MARKUP)] as const;
      } catch { return [k, []] as const; }
    })).then((rows) => { if (alive) setHistory(Object.fromEntries(rows)); });
    load();
    const id = setInterval(load, 600_000);
    return () => { alive = false; clearInterval(id); };
  }, [keys]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/\s+/g, "");
    const list = (data?.cards ?? []).filter((c) =>
      c.memoryGb >= minMem && (!onlyFree || c.available > 0) &&
      (!s || c.name.toLowerCase().replace(/\s+/g, "").includes(s) || c.key.includes(s)));
    return list.sort((a, b) => {
      const x = sortValue(a, sort.k), y = sortValue(b, sort.k);
      const d = typeof x === "string" ? x.localeCompare(y as string) : x - (y as number);
      return d * sort.dir || a.usdPerHour - b.usdPerHour;
    });
  }, [data, q, minMem, onlyFree, sort]);

  const toggleSort = (k: SortKey) => setSort((s) => (s.k === k ? { k, dir: (s.dir * -1) as 1 | -1 } : { k, dir: k === "name" ? 1 : k === "memory" || k === "free" || k === "starts" ? -1 : 1 }));
  const togglePick = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : p.length >= 4 ? p : [...p, k]));
  const reset = () => { setQ(""); setMinMem(0); setOnlyFree(false); };

  const Th = ({ k, label }: { k: SortKey; label: string }) => (
    <th aria-sort={sort.k === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => toggleSort(k)}>
        {label}<span className="mk-arrow" aria-hidden="true">{sort.k === k ? (sort.dir === 1 ? "▲" : "▼") : ""}</span>
      </button>
    </th>
  );

  const startCell = (c: GpuCard) => {
    const r = c.startRecord.real, d = c.startRecord.dry;
    return (
      <>
        {r.starts === 0 ? <span className="muted">{t("market.noRealStarts")}</span> : (
          <span>{t("market.startsReal", { ready: r.ready, starts: r.starts })}
            {r.medianSecondsToReady != null && <span className="mk-iface">{t("market.median", { s: r.medianSecondsToReady })}</span>}
          </span>
        )}
        {d.starts > 0 && <span className="mk-dry" style={{ display: "block" }}>{t("market.dryStarts", { ready: d.ready, starts: d.starts })}</span>}
      </>
    );
  };
  const spark = (c: GpuCard) => {
    const pts = history[c.key];
    if (!pts) return <span className="skeleton" style={{ display: "inline-block", width: 90, height: 14 }} />;
    if (pts.length < 2) return <span className="mk-dry">{t("market.noHistory")}</span>;
    return <Sparkline points={pts} label={t("market.sparkLabel", { name: c.name })} />;
  };
  const free = (c: GpuCard) => (
    <>
      <span className={c.available > 0 ? "" : "muted"}><Roll value={c.available} format={int} /> <span className="muted">/ {c.total}</span></span>
      <span className="mk-free-bar" aria-hidden="true"><i style={{ transform: `scaleX(${c.total ? c.available / c.total : 0})` }} /></span>
    </>
  );
  const pick = (c: GpuCard) => (
    <input type="checkbox" checked={picked.includes(c.key)} onChange={() => togglePick(c.key)}
      disabled={!picked.includes(c.key) && picked.length >= 4} aria-label={t("market.pickCard", { name: c.name })} />
  );
  const href = (c: GpuCard) => `/gpu/${c.key}`;
  const rentHref = (c: GpuCard) => `/?card=${c.key}#rent`;

  return (
    <>
      <div className="mk-between" style={{ marginBottom: 14 }}>
        <p className="mk-small muted" style={{ margin: 0 }}>
          {data ? <>{t("market.totals", { available: data.totals.available, total: data.totals.total })} · {t("market.updated", { ago: ago(data.at, now) ?? "0 s" })}</> : " "}
        </p>
      </div>

      <div className="mk-tools">
        <label>
          <span className="label">{t("market.search")}</span>
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("market.searchPlaceholder")} />
        </label>
        <label>
          <span className="label">{t("market.minMemory")}</span>
          <select className="select" value={minMem} onChange={(e) => setMinMem(Number(e.target.value))}>
            {MEMORY_STEPS.map((m) => <option key={m} value={m}>{m === 0 ? t("market.anyMemory") : `${m} GB`}</option>)}
          </select>
        </label>
        <label className="mk-check">
          <input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} />
          {t("market.onlyFree")}
        </label>
      </div>

      {error && !data && (
        <div className="panel" role="alert">
          <p className="error">{t("market.error", { error })}</p>
          <button className="btn btn-s" type="button" onClick={() => location.reload()}>{t("market.retry")}</button>
        </div>
      )}
      {error && data && <p className="notice mk-small" role="status">{t("market.stale", { error })}</p>}

      {loading && !data && !error && (
        <div className="panel" aria-busy="true">
          <span className="label">{t("market.loading")}</span>
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton" style={{ height: 34, margin: "12px 0" }} />)}
        </div>
      )}

      {data && rows.length === 0 && (
        <div className="panel">
          <p>{t("market.empty")}</p>
          <button className="btn btn-q" type="button" onClick={reset}>{t("market.resetFilters")}</button>
        </div>
      )}

      {data && rows.length > 0 && (
        <>
          <div className="panel mk-tablewrap" style={{ padding: "8px 12px" }}>
            <table className="table mk-table">
              <thead>
                <tr>
                  <th><span className="mk-sr">{t("market.col.pick")}</span></th>
                  <Th k="name" label={t("market.col.name")} />
                  <Th k="memory" label={t("market.col.memory")} />
                  <Th k="perSecond" label={t("market.col.perSecond")} />
                  <Th k="perHour" label={t("market.col.perHour")} />
                  <Th k="holder" label={t("market.col.holder")} />
                  <Th k="free" label={t("market.col.free")} />
                  <Th k="starts" label={t("market.col.starts")} />
                  <th>{t("market.col.history")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((c, i) => (
                  <tr key={`${c.key}|${c.interface}`} className="mk-in" style={{ ["--i" as string]: Math.min(i, 14) }} data-picked={picked.includes(c.key)}>
                    <td>{pick(c)}</td>
                    <td><Link className="mk-name" href={href(c)}>{c.name}</Link><span className="mk-iface">{c.interface}</span></td>
                    <td className="num">{c.memoryGb} GB</td>
                    <td><Roll value={c.usdPerSecond} format={usdSec} /></td>
                    <td><strong><Roll value={c.usdPerHour} format={(n) => usd(n)} /></strong></td>
                    <td className="mk-hot"><Roll value={c.holderUsdPerHour} format={(n) => usd(n)} /></td>
                    <td>{free(c)}</td>
                    <td className="mk-small">{startCell(c)}</td>
                    <td>{spark(c)}</td>
                    <td><Link className="btn btn-q mk-rent" href={rentHref(c)} aria-label={t("market.rentCard", { name: c.name })}>{t("market.rent")}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mk-cards">
            {rows.map((c, i) => (
              <article key={`${c.key}|${c.interface}`} className="panel mk-card mk-in" style={{ ["--i" as string]: Math.min(i, 10) }}>
                <div className="mk-between">
                  <div><Link className="mk-name" href={href(c)}>{c.name}</Link><span className="mk-iface">{c.interface} · {c.memoryGb} GB</span></div>
                  <label className="mk-check" style={{ padding: 0 }}>{pick(c)}</label>
                </div>
                <dl>
                  <div><dt>{t("market.col.perHour")}</dt><dd><strong><Roll value={c.usdPerHour} format={(n) => usd(n)} /></strong></dd></div>
                  <div><dt>{t("market.col.perSecond")}</dt><dd><Roll value={c.usdPerSecond} format={usdSec} /></dd></div>
                  <div><dt>{t("market.col.holder")}</dt><dd className="mk-hot"><Roll value={c.holderUsdPerHour} format={(n) => usd(n)} /></dd></div>
                  <div><dt>{t("market.col.free")}</dt><dd>{free(c)}</dd></div>
                  <div style={{ gridColumn: "1 / -1" }}><dt>{t("market.col.starts")}</dt><dd className="mk-small">{startCell(c)}</dd></div>
                </dl>
                <div className="mk-between">
                  {spark(c)}
                  <Link className="btn btn-q mk-rent" href={rentHref(c)} aria-label={t("market.rentCard", { name: c.name })}>{t("market.rent")}</Link>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {picked.length > 0 && (
        <div className="panel mk-comparebar" role="region" aria-label={t("compare.title")}>
          <span className="mk-small">
            {picked.length < 2 ? t("market.pickHint") : picked.length >= 4 ? t("market.pickMax") : picked.map((k) => data?.cards.find((c) => c.key === k)?.name ?? k).join(", ")}
          </span>
          <span className="mk-row">
            <button className="btn btn-q" type="button" onClick={() => setPicked([])}>{t("market.clear")}</button>
            <button className="btn btn-p" type="button" disabled={picked.length < 2}
              onClick={() => router.push(`/compare?cards=${picked.join(",")}`)}>
              {t("market.compare", { n: picked.length })}
            </button>
          </span>
        </div>
      )}
    </>
  );
}
