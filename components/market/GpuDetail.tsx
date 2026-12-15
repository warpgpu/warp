"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/components/i18n";
import { formatDuration } from "@/lib/client/format";
import { PriceChart } from "./PriceChart";
import { Backdrop, getJson, int, JOB_DEFAULTS, JOB_KINDS, Roll, usd, usdSec, usePoll, type Estimate, type GpuCard, type GpusResponse, type HistoryPoint, type JobKind, type StartNumbers } from "./shared";

const RANGES = [1, 7, 30];

function StartBlock({ title, n, none }: { title: string; n: StartNumbers; none: string }) {
  const t = useT();
  return (
    <div className="mk-stat">
      <span className="label">{title}</span>
      {n.starts === 0 ? <span className="muted">{none}</span> : (
        <>
          <span>{t("gpu.startLine", { ready: n.ready, starts: n.starts })}</span>
          {n.medianSecondsToReady != null && <span className="muted mk-small">{t("gpu.startMedian", { s: n.medianSecondsToReady })}</span>}
        </>
      )}
    </div>
  );
}

function EstimateRow({ cardKey, job }: { cardKey: string; job: JobKind }) {
  const t = useT();
  const [amount, setAmount] = useState(String(JOB_DEFAULTS[job]));
  const [res, setRes] = useState<{ est?: Estimate; error?: string; loading: boolean }>({ loading: true });
  useEffect(() => {
    const n = Number(amount);
    if (!amount || !Number.isFinite(n) || n <= 0) { setRes({ loading: false }); return; }
    setRes((r) => ({ ...r, loading: true }));
    const ctl = new AbortController();
    const id = setTimeout(async () => {
      try {
        const j = await getJson<{ estimate: Estimate }>(`/api/estimate?card=${cardKey}&job=${job}&amount=${n}`, ctl.signal);
        setRes({ est: j.estimate, loading: false });
      } catch (e) {
        if (!ctl.signal.aborted) setRes({ error: e instanceof Error ? e.message : "Request failed.", loading: false });
      }
    }, 300);
    return () => { clearTimeout(id); ctl.abort(); };
  }, [amount, cardKey, job]);
  const id = `est-${job}`;
  return (
    <tr>
      <th scope="row"><label htmlFor={id} style={{ fontWeight: 500 }}>{t(`gpu.job.${job}`)}</label></th>
      <td>
        <input id={id} className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
          aria-invalid={amount !== "" && !(Number(amount) > 0)} style={{ padding: "8px 10px", width: 96 }} />
      </td>
      {res.error ? <td colSpan={2} className="mk-small error">{res.error}</td>
        : res.est && !res.est.fits ? <td colSpan={2} className="mk-small muted">{t("gpu.estNoFit")}</td>
        : (
          <>
            <td className="num" aria-busy={res.loading}>{res.est ? formatDuration(res.est.seconds) : "–"}</td>
            <td className="num" aria-busy={res.loading}><strong>{res.est ? <Roll value={res.est.usd} format={(n) => usd(n, n < 1 ? 4 : 2)} /> : "–"}</strong></td>
          </>
        )}
    </tr>
  );
}

function Detail({ c }: { c: GpuCard }) {
  const t = useT();
  const [days, setDays] = useState(7);
  const hist = usePoll<{ points: HistoryPoint[] }>(`/api/gpus/history?key=${c.key}&days=${days}`, 600_000);
  const rentHref = `/?card=${c.key}#rent`;
  return (
    <>
      <div className="grid-2" style={{ alignItems: "start" }}>
        <section className="panel mk-in" style={{ ["--i" as string]: 2 }}>
          <div className="mk-row" style={{ alignItems: "baseline", gap: 10 }}>
            <span className="mk-big"><Roll value={c.usdPerHour} format={(n) => usd(n)} /></span>
            <span className="muted">{t("gpu.perHour")}</span>
          </div>
          <p className="muted" style={{ marginTop: 6 }}>
            <Roll value={c.usdPerSecond} format={usdSec} /> {t("gpu.perSecond")} · <span className="mk-hot">{t("gpu.holderPrice", { price: usd(c.holderUsdPerHour) })}</span>
          </p>
          <div className="grid-3" style={{ marginTop: 18, gap: 14 }}>
            <div className="mk-stat"><span className="label">{t("gpu.memory")}</span><strong>{c.memoryGb} GB</strong></div>
            <div className="mk-stat"><span className="label">{t("gpu.interface")}</span><strong>{c.interface}</strong></div>
            <div className="mk-stat"><span className="label">{t("gpu.free")}</span><strong><Roll value={c.available} format={int} /> <span className="muted">/ {c.total}</span></strong></div>
          </div>
          <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "18px 0" }} />
          <h3>{t("gpu.startTitle")}</h3>
          <div className="grid-2" style={{ gap: 14 }}>
            <StartBlock title={t("gpu.startReal")} n={c.startRecord.real} none={t("gpu.startNone")} />
            <StartBlock title={t("gpu.startDry")} n={c.startRecord.dry} none={t("gpu.startNoneDry")} />
          </div>
        </section>

        <section className="panel mk-in" id="rent" style={{ ["--i" as string]: 3 }}>
          {/* The shared rent box (components/RentBox.tsx) goes here once the home agent ships it. */}
          <h2 style={{ fontSize: 30 }}>{t("gpu.rentTitle")}</h2>
          <p className="muted">{t("gpu.rentBody")}</p>
          <Link className="btn btn-p" href={rentHref}>{t("gpu.rentGo", { name: c.name })}</Link>
        </section>
      </div>

      <section className="panel mk-in" style={{ marginTop: 20, ["--i" as string]: 4 }}>
        <div className="mk-between">
          <div>
            <h3 style={{ margin: 0 }}>{t("gpu.chartTitle")}</h3>
            <p className="muted mk-small" style={{ margin: "4px 0 0" }}>{t("gpu.chartNote")}</p>
          </div>
          <div className="chips" role="group" aria-label={t("gpu.chartTitle")}>
            {RANGES.map((d) => <button key={d} type="button" className="chip" aria-pressed={d === days} onClick={() => setDays(d)}>{t("gpu.days", { n: d })}</button>)}
          </div>
        </div>
        <div style={{ marginTop: 14 }}>
          {hist.error && !hist.data ? <p className="error">{t("gpu.historyError", { error: hist.error })}</p>
            : !hist.data ? <div className="skeleton" style={{ height: 220 }} />
            : hist.data.points.length < 2 ? <p className="notice">{t("gpu.noHistory")}</p>
            : <PriceChart points={hist.data.points} name={c.name} days={days} />}
        </div>
      </section>

      <section className="panel mk-in" style={{ marginTop: 20, ["--i" as string]: 5 }}>
        <h3 style={{ marginBottom: 4 }}>{t("gpu.estTitle")}</h3>
        <p className="muted mk-small"><span className="tag tag-warn">{t("gpu.estTag")}</span> {t("gpu.estNote")}</p>
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead><tr><th /><th>{t("gpu.estAmount")}</th><th>{t("gpu.estTime")}</th><th>{t("gpu.estCost")}</th></tr></thead>
            <tbody>{JOB_KINDS.map((j) => <EstimateRow key={j} cardKey={c.key} job={j} />)}</tbody>
          </table>
        </div>
      </section>
    </>
  );
}

export function GpuDetail({ cardKey }: { cardKey: string }) {
  const t = useT();
  const { data, error } = usePoll<GpusResponse>("/api/gpus", 60_000);
  const c = data?.cards.find((x) => x.key === cardKey);
  return (
    <>
      <Backdrop />
      <main className="page">
        <Link href="/market" className="btn btn-q mk-in" style={{ marginBottom: 18 }}>← {t("gpu.back")}</Link>
        <header className="page-head">
          <span className="mk-kicker mk-plain mk-in">{c ? `${c.interface} · ${c.memoryGb} GB` : cardKey}</span>
          <h1 className="warp-in">{c?.name ?? (data ? cardKey : " ")}</h1>
        </header>
        {error && !data && <p className="error" role="alert">{t("market.error", { error })}</p>}
        {!data && !error && <div className="panel" aria-busy="true"><span className="label">{t("gpu.loading")}</span><div className="skeleton" style={{ height: 200 }} /></div>}
        {data && !c && <div className="panel"><p>{t("gpu.notFound")}</p><Link className="btn btn-s" href="/market">{t("gpu.back")}</Link></div>}
        {c && <Detail c={c} />}
      </main>
    </>
  );
}
