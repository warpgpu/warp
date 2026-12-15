"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/components/i18n";
import { formatDuration } from "@/lib/client/format";
import { ago, Backdrop, Head, int, Roll, usd, useCopy, usePoll, type GpusResponse } from "./shared";

/* ---------- /live ---------- */
interface Board { runningNow: { card: string; count: number }[]; runningTotal: number; gpuSecondsBilled: number; rentals: number; shortestFinishedSeconds: number | null; label: string }
interface LiveBoard { real: Board; dry: Board; at: string }

function BoardPanel({ b, kind, i }: { b: Board; kind: "real" | "dry"; i: number }) {
  const t = useT();
  return (
    <section className="panel mk-in mk-tile" style={{ ["--i" as string]: i }}>
      <div className="mk-between" style={{ marginBottom: 14 }}>
        <h2 style={{ fontSize: 24, margin: 0 }}>{kind === "real" ? t("live.realTitle") : t("live.dryTitle")}</h2>
        <span className={`tag ${kind === "real" ? "tag-ok" : ""}`}>{kind === "real" ? t("live.tagReal") : t("live.tagDry")}</span>
      </div>
      <p className="muted mk-small">{kind === "real" ? t("live.realNote") : t("live.dryNote")}</p>
      <div className="grid-2" style={{ gap: 18 }}>
        <div className="mk-stat"><span className="label">{t("live.running")}</span><span className="mk-big"><Roll value={b.runningTotal} format={int} /></span></div>
        <div className="mk-stat"><span className="label">{t("live.seconds")}</span><span className="mk-big"><Roll value={b.gpuSecondsBilled} format={int} /></span></div>
        <div className="mk-stat"><span className="label">{t("live.rentals")}</span><span className="mk-big"><Roll value={b.rentals} format={int} /></span></div>
        <div className="mk-stat"><span className="label">{t("live.shortest")}</span>
          <span className="mk-big">{b.shortestFinishedSeconds == null ? <span className="muted" style={{ fontSize: 20 }}>{t("live.noneYet")}</span> : b.shortestFinishedSeconds < 60 ? `${b.shortestFinishedSeconds.toFixed(3)} s` : formatDuration(b.shortestFinishedSeconds)}</span>
        </div>
      </div>
      <h3 style={{ marginTop: 22, fontSize: 17 }}>{t("live.byCard")}</h3>
      {b.runningNow.length === 0 ? <p className="muted">{t("live.none")}</p> : (
        <table className="table">
          <tbody>
            {b.runningNow.map((r) => (
              <tr key={r.card}><td><Link className="mk-name" href={`/gpu/${r.card}`}>{r.card}</Link></td><td className="num" style={{ textAlign: "right" }}><Roll value={r.count} format={int} /></td></tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function LivePage() {
  const t = useT();
  const { data, error } = usePoll<LiveBoard>("/api/live", 15_000);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  return (
    <>
      <Backdrop />
      <main className="page">
        <Head kicker={t("live.kicker")} title={t("live.title")} sub={t("live.sub")} />
        {error && <p className={data ? "notice mk-small" : "error"} role="alert">{t("live.error", { error })}</p>}
        {!data && !error && <div className="grid-2" aria-busy="true"><div className="skeleton" style={{ height: 320 }} /><div className="skeleton" style={{ height: 320 }} /></div>}
        {data && (
          <>
            <p className="muted mk-small"><span className="mk-dot ok" aria-hidden="true" />{t("live.updated", { ago: ago(data.at, now) ?? "0 s" })}</p>
            <div className="grid-2" style={{ alignItems: "start" }}>
              <BoardPanel b={data.real} kind="real" i={2} />
              <BoardPanel b={data.dry} kind="dry" i={3} />
            </div>
          </>
        )}
      </main>
    </>
  );
}

/* ---------- /status ---------- */
interface Status { mode: "off" | "dry" | "live"; lastChargeAt: string | null; lastPricePointAt: string | null; akashFeed: { reachable: boolean; error: string | null }; treasury: string | null; at: string }

export function StatusPage() {
  const t = useT();
  const [tick, setTick] = useState(0);
  const { data, error, loading } = usePoll<Status>(`/api/status?n=${tick}`, 60_000);
  const when = (iso: string | null) => (iso ? <>{t("status.ago", { ago: ago(iso, data ? new Date(data.at).getTime() : Date.now()) ?? "" })} <span className="muted mk-small">({new Date(iso).toLocaleString()})</span></> : <span className="muted">{t("status.never")}</span>);
  return (
    <>
      <Backdrop />
      <main className="page" style={{ maxWidth: 900 }}>
        <Head kicker={t("status.kicker")} title={t("status.title")} sub={t("status.sub")} />
        {error && <p className="error" role="alert">{t("status.error", { error })}</p>}
        {!data && !error && <div className="panel" aria-busy="true"><span className="label">{t("status.loading")}</span><div className="skeleton" style={{ height: 240 }} /></div>}
        {data && (
          <section className="panel mk-in" style={{ ["--i" as string]: 2 }}>
            <dl className="mk-kv">
              <dt>{t("status.mode")}</dt>
              <dd><span className={`tag ${data.mode === "live" ? "tag-ok" : data.mode === "dry" ? "tag-warn" : "tag-bad"}`}>{data.mode}</span> {t(`status.mode.${data.mode}`)}</dd>
              <dt>{t("status.feed")}</dt>
              <dd><span className={`mk-dot ${data.akashFeed.reachable ? "ok" : "bad"}`} aria-hidden="true" />{data.akashFeed.reachable ? t("status.feedOk") : t("status.feedDown")}
                {data.akashFeed.error && <span className="error mk-small" style={{ display: "block" }}>{data.akashFeed.error}</span>}</dd>
              <dt>{t("status.lastCharge")}</dt>
              <dd>{when(data.lastChargeAt)}</dd>
              <dt>{t("status.lastPrice")}</dt>
              <dd>{when(data.lastPricePointAt)}</dd>
              <dt>{t("status.treasury")}</dt>
              <dd>{data.treasury ? <><span className="mk-addr">{data.treasury}</span><br /><a href={`https://solscan.io/account/${data.treasury}`} rel="noopener" target="_blank">{t("status.solscan")}</a></> : <span className="muted">{t("status.treasuryNone")}</span>}</dd>
            </dl>
            <div className="mk-between" style={{ marginTop: 16 }}>
              <span className="muted mk-small">{t("status.checked", { time: new Date(data.at).toLocaleString() })}</span>
              <button className="btn btn-q" type="button" disabled={loading} onClick={() => setTick((n) => n + 1)}>{t("status.refresh")}</button>
            </div>
          </section>
        )}
      </main>
    </>
  );
}

/* ---------- /coin ---------- */
export function CoinPage({ mint, minAtoms }: { mint: string; minAtoms: string }) {
  const t = useT();
  const { copied, copy } = useCopy();
  const { data, error } = usePoll<GpusResponse>("/api/gpus", 60_000);
  const ex = data?.cards.find((c) => c.key === "a100/80Gi") ?? data?.cards.find((c) => c.available > 0) ?? data?.cards[0];
  return (
    <>
      <Backdrop />
      <main className="page" style={{ maxWidth: 1000 }}>
        <div className="mk-between" style={{ alignItems: "flex-start", gap: 28 }}>
          <div style={{ flex: "1 1 480px" }}>
            <Head kicker={t("coin.kicker")} title={t("coin.title")} />
          </div>
          <div className="mk-coin mk-in" aria-hidden="true" style={{ ["--i" as string]: 2, opacity: mint ? 1 : 0.8, borderStyle: mint ? "solid" : "dashed" }}>$WARP</div>
        </div>

        <section className="panel mk-in" style={{ ["--i" as string]: 3, marginBottom: 20 }}>
          {mint ? (
            <>
              <span className="label">{t("coin.ca")}</span>
              <p className="mk-addr" style={{ fontSize: 17 }}>{mint}</p>
              <div className="mk-row">
                <button className="btn btn-p" type="button" onClick={() => copy(mint)}>{copied ? t("coin.copied") : t("coin.copy")}</button>
                <a className="btn btn-s" href={`https://solscan.io/token/${mint}`} rel="noopener" target="_blank">{t("coin.solscan")}</a>
              </div>
              <span className="mk-sr" role="status">{copied ? t("coin.copied") : ""}</span>
            </>
          ) : <p style={{ margin: 0, fontSize: 19 }}>{t("coin.notLaunched")}</p>}
        </section>

        <div className="grid-2" style={{ alignItems: "start" }}>
          <section className="panel mk-in" style={{ ["--i" as string]: 4 }}>
            <h2 style={{ fontSize: 28 }}>{t("coin.perkTitle")}</h2>
            <p>{t("coin.perkBody")}</p>
            <p className="mk-big" style={{ margin: "8px 0 0" }}><span className="mk-strike">25%</span> <span className="mk-hot">15%</span></p>
          </section>

          <section className="panel mk-in" style={{ ["--i" as string]: 5 }}>
            {error && !data && <p className="error">{t("coin.exampleError", { error })}</p>}
            {!data && !error && <><span className="label">{t("coin.exampleLoading")}</span><div className="skeleton" style={{ height: 140 }} /></>}
            {ex && (
              <>
                <h2 style={{ fontSize: 24 }}>{t("coin.exampleTitle", { name: ex.name })}</h2>
                <dl className="mk-kv">
                  <dt>{t("coin.akash")}</dt><dd className="num"><Roll value={ex.akashUsdPerHour} format={(n) => usd(n, 4)} /> {t("gpu.perHour")}</dd>
                  <dt>{t("coin.everyone")}</dt><dd className="num"><Roll value={ex.usdPerHour} format={(n) => usd(n, 4)} /> {t("gpu.perHour")}</dd>
                  <dt>{t("coin.holders")}</dt><dd className="num mk-hot"><strong><Roll value={ex.holderUsdPerHour} format={(n) => usd(n, 4)} /></strong> {t("gpu.perHour")}</dd>
                </dl>
                <p style={{ marginTop: 14 }}>{t("coin.saved", { hour: usd(ex.usdPerHour - ex.holderUsdPerHour, 4), day: usd((ex.usdPerHour - ex.holderUsdPerHour) * 8, 2) })}</p>
                <Link className="btn btn-q" href="/market">{t("coin.seeMarket")}</Link>
              </>
            )}
          </section>
        </div>

        <section className="panel mk-in" style={{ ["--i" as string]: 6, marginTop: 20 }}>
          <h2 style={{ fontSize: 28 }}>{t("coin.checkTitle")}</h2>
          <ol style={{ paddingLeft: 22, margin: 0, display: "grid", gap: 8 }}>
            <li>{t("coin.check1")}</li>
            <li>{minAtoms === "1" ? t("coin.check2") : t("coin.check2min", { min: minAtoms })}</li>
            <li>{t("coin.check3")}</li>
          </ol>
          <p className="notice" style={{ marginTop: 18, marginBottom: 0 }}>{t("coin.noPromise")}</p>
        </section>
      </main>
    </>
  );
}
