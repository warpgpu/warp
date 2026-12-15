"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client/pay";
import { setupById } from "@/lib/setups";
import { useT } from "@/components/i18n";
import { ConfirmButton, errText } from "./ui";

interface Saved { id: string; name: string; card: string; setup: string; capMinutes: number | null; image: string | null; port: number | null }

/** The home page's rent box reads these query keys. */
function rentHref(s: Saved) {
  const q = new URLSearchParams({ card: s.card, setup: s.setup });
  if (s.capMinutes != null) q.set("cap", String(s.capMinutes));
  if (s.image) q.set("image", s.image);
  if (s.port != null) q.set("port", String(s.port));
  return `/?${q.toString()}`;
}

function capText(min: number | null, none: string) {
  if (min == null) return none;
  return min % 60 === 0 ? `${min / 60} h` : `${min} min`;
}

export function SavedSetups() {
  const t = useT();
  const [rows, setRows] = useState<Saved[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await api<{ setups: Saved[] }>("/api/setups", { cache: "no-store" })).setups);
      setLoadErr(null);
    } catch (e) {
      setLoadErr(errText(e));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const remove = async (id: string) => {
    setBusy(id);
    setErr(null);
    try {
      await api(`/api/setups/${encodeURIComponent(id)}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="panel warp-card" aria-labelledby="saved-h">
      <div className="panel-head">
        <h2 id="saved-h">{t("account.saved.title")}</h2>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {loadErr ? (
        <p className="error" role="alert">{loadErr} <button type="button" className="btn btn-q btn-sm" onClick={() => void load()}>{t("account.retry")}</button></p>
      ) : rows == null ? (
        <div className="skeleton" style={{ height: 48 }} />
      ) : rows.length === 0 ? (
        <p className="empty">{t("account.saved.none")}</p>
      ) : (
        <ul className="row-list">
          {rows.map((s) => (
            <li key={s.id}>
              <div className="row-main">
                <b>{s.name}</b>
                <span className="muted">
                  {s.card} · {setupById(s.setup)?.name ?? s.setup}
                  {s.image ? ` (${s.image}:${s.port})` : ""} · {t("account.saved.cap")} {capText(s.capMinutes, t("account.saved.noCap"))}
                </span>
              </div>
              <div className="row-act">
                <Link className="btn btn-s btn-sm" href={rentHref(s)}>{t("account.saved.rent")}</Link>
                <ConfirmButton label={t("account.saved.delete")} confirm={t("account.saved.deleteSure")} busy={busy === s.id} onConfirm={() => void remove(s.id)} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
