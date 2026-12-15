"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatDuration, formatMicro } from "@/lib/client/format";
import { useT } from "@/components/i18n";
import { Backdrop, Gate, Roll, errText, useNow, usePoll } from "@/components/account/ui";
import { StatusTag } from "./MachinePage";
import { liveSpent, runSeconds, type Machine } from "./live";

const RANK: Record<string, number> = { running: 0, starting: 1, stopped: 2, failed: 3 };

export function MachinesPage() {
  return (
    <main className="page acct">
      <Backdrop />
      <Gate title="machines.gate.title">{() => <List />}</Gate>
    </main>
  );
}

function List() {
  const t = useT();
  const [rows, setRows] = useState<Machine[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const now = useNow(1000) + offset;

  const load = useCallback(async () => {
    try {
      const t0 = Date.now();
      const r = await fetch("/api/machines", { cache: "no-store" });
      const date = r.headers.get("date");
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status}).`);
      if (date) setOffset(Date.parse(date) - t0);
      setRows(j.machines);
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  const busy = rows?.some((m) => m.status === "running" || m.status === "starting");
  usePoll(load, busy ? 15000 : null);

  const sorted = rows
    ? [...rows].sort((a, b) => (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9) || Date.parse(b.createdAt) - Date.parse(a.createdAt))
    : null;

  return (
    <>
      <header className="page-head">
        <h1 className="warp-in">{t("machines.title")}</h1>
        <p className="muted">{t("machines.body")}</p>
      </header>
      {err && (
        <p className="error" role="alert">
          {err} <button type="button" className="btn btn-q btn-sm" onClick={() => void load()}>{t("account.retry")}</button>
        </p>
      )}
      {sorted == null ? (
        !err && (
          <div className="m-list" aria-busy="true">
            {[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 84, borderRadius: 18 }} />)}
          </div>
        )
      ) : sorted.length === 0 ? (
        <section className="panel warp-card">
          <h2>{t("machines.none.title")}</h2>
          <p className="muted">{t("machines.none.body")}</p>
          <Link href="/" className="btn btn-p">{t("machines.rent")}</Link>
        </section>
      ) : (
        <ul className="m-list">
          {sorted.map((m, i) => (
            <li key={m.id}>
              <Link href={`/m/${m.id}`} className="m-row" style={{ animationDelay: `${Math.min(i, 8) * 0.05}s` }}>
                <div>
                  <div className="m-name">{m.cardName}</div>
                  <div className="muted">{m.setupName} · {new Date(m.createdAt).toLocaleString()}</div>
                </div>
                <div className="m-mid row-act">
                  <StatusTag status={m.status} />
                  {m.dry && <span className="dry-tag">{t("machine.dry")}</span>}
                  {m.readyAt && <span className="muted num">{formatDuration(runSeconds(m, now))}</span>}
                </div>
                <div className="m-cost">
                  <Roll value={formatMicro(liveSpent(m, now), m.status === "running" ? 4 : 2)} />
                  {m.status === "running" && <div className="muted" style={{ fontSize: 14, fontWeight: 500 }}>{formatMicro(m.microPerHour)}{t("machines.perHour")}</div>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
