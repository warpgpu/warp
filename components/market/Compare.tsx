"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useT } from "@/components/i18n";
import { formatDuration } from "@/lib/client/format";
import { Backdrop, getJson, Head, JOB_DEFAULTS, JOB_KINDS, Roll, usd, usdSec, usePoll, type Estimate, type GpuCard, type GpusResponse, type JobKind } from "./shared";

interface Row { label: string; values: (number | null)[]; better: "low" | "high"; show: (v: number, c: GpuCard) => ReactNode }

export function Compare() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const keys = useMemo(() => (params.get("cards") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 4), [params]);
  const { data, error } = usePoll<GpusResponse>("/api/gpus", 60_000);
  const [job, setJob] = useState<JobKind>("images");
  const [amount, setAmount] = useState(String(JOB_DEFAULTS.images));
  const [est, setEst] = useState<Record<string, Estimate> | null>(null);
  const [estErr, setEstErr] = useState<string | null>(null);

  useEffect(() => {
    const n = Number(amount);
    if (!(n > 0)) { setEst(null); return; }
    const ctl = new AbortController();
    const id = setTimeout(async () => {
      try {
        const j = await getJson<{ estimates: { card: { key: string }; estimate: Estimate }[] }>(`/api/estimate?job=${job}&amount=${n}`, ctl.signal);
        setEst(Object.fromEntries(j.estimates.map((r) => [r.card.key, r.estimate])));
        setEstErr(null);
      } catch (e) {
        if (!ctl.signal.aborted) setEstErr(e instanceof Error ? e.message : "Request failed.");
      }
    }, 300);
    return () => { clearTimeout(id); ctl.abort(); };
  }, [job, amount]);

  const setKeys = (next: string[]) => router.replace(`/compare?cards=${next.join(",")}`, { scroll: false });
  const cards = keys.map((k) => data?.cards.find((c) => c.key === k)).filter((c): c is GpuCard => !!c);
  const missing = data ? keys.filter((k) => !data.cards.some((c) => c.key === k)) : [];
  const others = (data?.cards ?? []).filter((c) => !keys.includes(c.key));

  const startRate = (c: GpuCard) => (c.startRecord.real.starts ? c.startRecord.real.ready / c.startRecord.real.starts : null);
  const rows: Row[] = [
    { label: t("compare.row.perHour"), values: cards.map((c) => c.usdPerHour), better: "low", show: (v) => <strong><Roll value={v} format={(n) => usd(n)} /></strong> },
    { label: t("compare.row.perSecond"), values: cards.map((c) => c.usdPerSecond), better: "low", show: (v) => <Roll value={v} format={usdSec} /> },
    { label: t("compare.row.holder"), values: cards.map((c) => c.holderUsdPerHour), better: "low", show: (v) => <Roll value={v} format={(n) => usd(n)} /> },
    { label: t("compare.row.memory"), values: cards.map((c) => c.memoryGb), better: "high", show: (v) => `${v} GB` },
    { label: t("compare.row.perGb"), values: cards.map((c) => c.usdPerHour / c.memoryGb), better: "low", show: (v) => usd(v, 4) },
    { label: t("compare.row.free"), values: cards.map((c) => c.available), better: "high", show: (v, c) => <>{v} <span className="muted">/ {c.total}</span></> },
    {
      label: t("compare.row.starts"), values: cards.map(startRate), better: "high",
      show: (_v, c) => t("market.startsReal", { ready: c.startRecord.real.ready, starts: c.startRecord.real.starts }),
    },
    { label: t("compare.row.median"), values: cards.map((c) => c.startRecord.real.medianSecondsToReady), better: "low", show: (v) => `${v} s` },
    { label: `${t("compare.row.jobTime")}: ${amount || 0} × ${t(`gpu.job.${job}`)}`, values: cards.map((c) => (est?.[c.key]?.fits ? est[c.key].seconds : null)), better: "low", show: (v) => formatDuration(v) },
    { label: `${t("compare.row.jobCost")}: ${amount || 0} × ${t(`gpu.job.${job}`)}`, values: cards.map((c) => (est?.[c.key]?.fits ? est[c.key].usd : null)), better: "low", show: (v) => <Roll value={v} format={(n) => usd(n, n < 1 ? 4 : 2)} /> },
  ];

  const bestIdx = (r: Row) => {
    const vals = r.values.filter((v): v is number => v != null);
    if (vals.length < 2 || vals.every((v) => v === vals[0])) return new Set<number>();
    const target = r.better === "low" ? Math.min(...vals) : Math.max(...vals);
    return new Set(r.values.flatMap((v, i) => (v === target ? [i] : [])));
  };
  const noDataText = (rowIdx: number, c: GpuCard) => {
    if (rowIdx === 6 || rowIdx === 7) return t("market.noRealStarts");
    if (rowIdx >= 8) {
      const e = est?.[c.key];
      if (!est) return estErr ?? "…";
      if (!e) return t("gpu.estNoSpeed");
      if (!e.fits) return t("gpu.estNoFit");
    }
    return t("compare.noData");
  };

  return (
    <>
      <Backdrop />
      <main className="page">
        <Head kicker={t("compare.kicker")} title={t("compare.title")} sub={t("compare.sub")} />

        {error && !data && <p className="error" role="alert">{t("market.error", { error })}</p>}
        {!data && !error && <div className="panel" aria-busy="true"><span className="label">{t("compare.loading")}</span><div className="skeleton" style={{ height: 260 }} /></div>}
        {missing.length > 0 && <p className="notice mk-small">{t("compare.missing", { keys: missing.join(", ") })}</p>}

        {data && (
          <div className="panel mk-in" style={{ ["--i" as string]: 3 }}>
            <div className="mk-tools" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
              <label>
                <span className="label">{t("compare.job")}</span>
                <select className="select" value={job} onChange={(e) => { const j = e.target.value as JobKind; setJob(j); setAmount(String(JOB_DEFAULTS[j])); }}>
                  {JOB_KINDS.map((j) => <option key={j} value={j}>{t(`gpu.job.${j}`)}</option>)}
                </select>
              </label>
              <label>
                <span className="label">{t("compare.amount")}</span>
                <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} aria-invalid={amount !== "" && !(Number(amount) > 0)} />
              </label>
              {keys.length < 4 && (
                <label>
                  <span className="label">{t("compare.add")}</span>
                  <select className="select" value="" onChange={(e) => e.target.value && setKeys([...keys, e.target.value])}>
                    <option value="">{t("compare.addPick")}</option>
                    {others.filter((c, i, a) => a.findIndex((x) => x.key === c.key) === i).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
                  </select>
                </label>
              )}
            </div>

            {cards.length < 2 ? (
              <div className="notice"><p>{t("compare.needTwo")}</p><Link className="btn btn-s" href="/market">{t("compare.toMarket")}</Link></div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="mk-cmp">
                  <thead>
                    <tr>
                      <th />
                      {cards.map((c) => (
                        <th key={c.key} scope="col">
                          <Link className="mk-name" href={`/gpu/${c.key}`}>{c.name}</Link>
                          <span className="mk-iface">{c.interface}</span>
                          <span className="mk-row" style={{ gap: 6, marginTop: 8 }}>
                            <Link className="btn btn-q mk-rent" href={`/?card=${c.key}#rent`}>{t("market.rent")}</Link>
                            <button type="button" className="btn btn-q mk-rent" onClick={() => setKeys(keys.filter((k) => k !== c.key))} aria-label={t("compare.remove", { name: c.name })}>×</button>
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, ri) => {
                      const best = bestIdx(r);
                      return (
                        <tr key={ri}>
                          <th scope="row">{r.label}</th>
                          {cards.map((c, ci) => {
                            const v = r.values[ci];
                            return <td key={c.key} className={best.has(ci) ? "mk-best" : ""}>{v == null ? <span className="muted mk-small">{noDataText(ri, c)}</span> : r.show(v, c)}</td>;
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="muted mk-small" style={{ marginTop: 12 }}><span className="tag tag-warn">{t("gpu.estTag")}</span> {t("compare.estNote")}</p>
              </div>
            )}
          </div>
        )}
      </main>
    </>
  );
}
