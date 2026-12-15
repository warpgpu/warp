"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/pay";
import { formatDuration, formatMicro } from "@/lib/client/format";
import { useAccount } from "@/components/useAccount";
import { useT } from "@/components/i18n";
import type { Key } from "@/lib/i18n";
import { Backdrop, CopyButton, Gate, Roll, errText, useNow } from "@/components/account/ui";
import { liveSpent, perSecondMicro, runSeconds, useMachine, type Machine } from "./live";

const OPEN_KEY: Record<string, Key> = {
  jupyter: "machine.open.jupyter",
  desktop: "machine.open.desktop",
  comfyui: "machine.open.comfyui",
  openwebui: "machine.open.openwebui",
  custom: "machine.open.custom",
};

export function MachinePage({ id }: { id: string }) {
  return (
    <main className="page acct">
      <Backdrop />
      <Gate title="machine.gate.title">{() => <MachineBody id={id} />}</Gate>
    </main>
  );
}

/** Which step the machine is on: 0 order, 1 provider, 2 loading, 3 running, 4 stopped. */
function stepOf(m: Machine): number {
  if (m.status === "running") return 3;
  if (m.status === "stopped") return 4;
  if (m.readyAt) return 4;
  if (m.dry) return 2;
  if (m.akash?.provider) return 2;
  return 1;
}

export function Steps({ m }: { m: Machine }) {
  const t = useT();
  const failed = m.status === "failed";
  const at = stepOf(m);
  const labels: Key[] = ["machine.step.placed", "machine.step.provider", "machine.step.loading", "machine.step.running", failed ? "machine.step.failed" : "machine.step.stopped"];
  return (
    <ol className="steps" aria-label={t("machine.steps")}>
      {labels.map((k, i) => {
        let s = i < at ? "done" : i === at ? "now" : "todo";
        if (failed) s = i < at ? "done" : i === at ? "bad" : i === 4 ? "bad" : "todo";
        if (m.status === "stopped" && i === 4) s = "done";
        return (
          <li key={k} data-s={s} aria-current={s === "now" ? "step" : undefined}>
            {t(k)}
          </li>
        );
      })}
    </ol>
  );
}

function MachineBody({ id }: { id: string }) {
  const t = useT();
  const { machine: m, error, offset, reload } = useMachine(id);

  if (error && !m)
    return (
      <div className="acct-gate">
        <h1 className="warp-in">{error.status === 404 ? t("machine.notFound") : t("machine.loadError")}</h1>
        <p className="muted">{error.message}</p>
        <div className="actions">
          <Link className="btn btn-s" href="/machines">{t("machine.back")}</Link>
          {error.status !== 404 && <button className="btn btn-q" onClick={() => void reload()}>{t("account.retry")}</button>}
        </div>
      </div>
    );
  if (!m)
    return (
      <div aria-busy="true">
        <div className="skeleton" style={{ height: 52, width: "min(480px, 90%)" }} />
        <div className="skeleton" style={{ height: 180, marginTop: 24 }} />
      </div>
    );

  return (
    <>
      <header className="page-head" style={{ maxWidth: "none" }}>
        <div className="head-row">
          <Link href="/machines" className="muted">{t("machine.back")}</Link>
        </div>
        <h1 className="warp-in">
          {m.cardName} <span className="muted" style={{ fontWeight: 600 }}>· {m.setupName}</span>
        </h1>
        <div className="head-row">
          {m.dry && <span className="dry-tag">{t("machine.dry")}</span>}
          <StatusTag status={m.status} />
          <span className="muted num">{m.id}</span>
        </div>
      </header>

      <div className="acct-stack">
        <section className="panel warp-card">
          <Steps m={m} />
          {m.note && <p className="notice" style={{ marginTop: 18, marginBottom: 0 }}>{m.note}</p>}
          {m.status === "starting" && <p className="hint" style={{ marginTop: 14 }}>{t("machine.startingNote")}</p>}
        </section>

        {m.status === "running" && <Running m={m} offset={offset} onStopped={() => void reload()} />}
        {m.status === "stopped" && <Stopped m={m} />}
        {m.status === "failed" && (
          <section className="panel warp-card">
            <h2>{t("machine.failed.title")}</h2>
            <p className="ok-box"><b>{t("machine.failed.free")}</b></p>
            <div className="actions">
              <Link href="/" className="btn btn-p">{t("machine.again")}</Link>
            </div>
          </section>
        )}
      </div>
    </>
  );
}

export function StatusTag({ status }: { status: string }) {
  const t = useT();
  if (status === "running") return <span className="tag tag-ok"><span className="live-dot" />{t("machine.status.running")}</span>;
  if (status === "starting") return <span className="tag tag-warn">{t("machine.status.starting")}</span>;
  if (status === "failed") return <span className="tag tag-bad">{t("machine.status.failed")}</span>;
  return <span className="tag">{t("machine.status.stopped")}</span>;
}

function Running({ m, offset, onStopped }: { m: Machine; offset: number; onStopped: () => void }) {
  const t = useT();
  const now = useNow(1000) + offset;
  const { refresh } = useAccount();
  const [ask, setAsk] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const spent = liveSpent(m, now);
  const secs = runSeconds(m, now);
  const share = m.shareCode && m.setup !== "ssh" ? `${origin}/s/${m.shareCode}` : null;

  const stop = async () => {
    if (stopping) return;
    setStopping(true);
    setErr(null);
    try {
      const r = await api<{ spentMicro: string; balanceMicro: string }>(`/api/machines/${encodeURIComponent(m.id)}/stop`, { method: "POST" });
      sessionStorage.setItem(`warp-stop-${m.id}`, JSON.stringify(r));
      await refresh();
      onStopped();
    } catch (e) {
      setErr(errText(e));
      setStopping(false);
    }
  };

  return (
    <div className="m-hero">
      <section className="panel warp-card">
        <h2>{t("machine.use.title")}</h2>
        {m.setup === "ssh" && !m.dry ? (
          m.access && (
            <div className="cmd">
              <code>{m.access}</code>
              <CopyButton text={m.access} />
            </div>
          )
        ) : (
          m.url && (
            <a className="btn btn-p open-btn" href={m.url} target="_blank" rel="noreferrer">
              {t(m.dry && m.setup === "ssh" ? "machine.open.custom" : (OPEN_KEY[m.setup] ?? "machine.open.custom"))} ↗
            </a>
          )
        )}
        {m.access && (m.setup !== "ssh" || m.dry) && <p className="muted" style={{ marginTop: 14 }}>{m.access}</p>}
        {m.setup === "ssh" && !m.dry && <p className="hint">{t("machine.sshNote")}</p>}

        {share && (
          <div className="field">
            <span className="label">{t("machine.share.title")}</span>
            <div className="cmd">
              <code>{share}</code>
              <CopyButton text={share} />
            </div>
            <p className="hint">{t("machine.share.note")}{m.setup === "jupyter" ? ` ${t("machine.share.jupyter")}` : ""}</p>
          </div>
        )}
      </section>

      <section className="panel warp-card" aria-labelledby="cost-h">
        <h2 id="cost-h" className="label" style={{ fontSize: 15, fontWeight: 500 }}>{t("machine.cost.spent")}</h2>
        <div className="cost-big" aria-live="off"><Roll value={formatMicro(spent, 4)} /></div>
        <dl className="kv">
          <dt>{t("machine.cost.perSecond")}</dt>
          <dd>{formatMicro(perSecondMicro(m), 6)}</dd>
          <dt>{t("machine.cost.perHour")}</dt>
          <dd>{formatMicro(m.microPerHour)}</dd>
          <dt>{t("machine.cost.time")}</dt>
          <dd>{formatDuration(secs)}</dd>
          {m.capSeconds != null && (
            <>
              <dt>{t("machine.cost.capTime")}</dt>
              <dd>{t("machine.cost.capTimeValue", { at: formatDuration(m.capSeconds), left: formatDuration(Math.max(0, m.capSeconds - secs)) })}</dd>
            </>
          )}
          {m.capMicro != null && (
            <>
              <dt>{t("machine.cost.capSpend")}</dt>
              <dd>{formatMicro(m.capMicro)}</dd>
            </>
          )}
        </dl>
        <p className="hint">{t("machine.cost.note")}</p>

        <div className="actions">
          {!ask ? (
            <button type="button" className="btn btn-danger" onClick={() => setAsk(true)}>
              {t("machine.stop.button")}
            </button>
          ) : (
            <div className="stop-ask" role="alertdialog" aria-labelledby="stop-q">
              <b id="stop-q">{t("machine.stop.ask")}</b>
              <span className="muted">{t("machine.stop.askBody")}</span>
              <div className="row-act">
                <button type="button" className="btn btn-danger" onClick={() => void stop()} disabled={stopping} autoFocus>
                  {stopping ? t("machine.stop.going") : t("machine.stop.yes")}
                </button>
                <button type="button" className="btn btn-q" onClick={() => setAsk(false)} disabled={stopping}>
                  {t("machine.stop.no")}
                </button>
              </div>
            </div>
          )}
        </div>
        {err && <p className="error" role="alert">{err}</p>}
      </section>
    </div>
  );
}

function Stopped({ m }: { m: Machine }) {
  const t = useT();
  const { account } = useAccount();
  const [final, setFinal] = useState<{ spentMicro: string; balanceMicro: string } | null>(null);
  useEffect(() => {
    const raw = sessionStorage.getItem(`warp-stop-${m.id}`);
    if (raw) setFinal(JSON.parse(raw));
  }, [m.id]);
  // The stop reply carries the final spend; the machine row holds the same number on a later visit.
  const spent = final?.spentMicro ?? m.spentMicro;
  const balance = account?.balanceMicro ?? final?.balanceMicro ?? null;
  return (
    <section className="panel warp-card">
      <h2>{t("machine.stopped.title")}</h2>
      <div className="stats">
        <div className="stat">
          <span className="label">{t("machine.stopped.spent")}</span>
          <div className="stat-v"><Roll value={formatMicro(spent, 4)} /></div>
        </div>
        <div className="stat">
          <span className="label">{t("machine.stopped.ran")}</span>
          <div className="stat-v num">{formatDuration(runSeconds(m, Date.now()))}</div>
        </div>
        <div className="stat">
          <span className="label">{t("machine.stopped.balance")}</span>
          <div className="stat-v">{balance != null ? <Roll value={formatMicro(balance)} /> : "–"}</div>
        </div>
      </div>
      <div className="actions">
        <Link href="/" className="btn btn-p">{t("machine.again")}</Link>
        <Link href="/account#topup" className="btn btn-q">{t("machine.topup")}</Link>
      </div>
    </section>
  );
}
