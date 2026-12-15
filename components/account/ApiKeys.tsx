"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client/pay";
import { useT } from "@/components/i18n";
import { ConfirmButton, CopyButton, errText } from "./ui";

interface KeyRow { prefix: string; label: string; createdAt: string }

export function ApiKeys() {
  const t = useT();
  const [keys, setKeys] = useState<KeyRow[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ key: string; label: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setKeys((await api<{ keys: KeyRow[] }>("/api/keys", { cache: "no-store" })).keys);
      setLoadErr(null);
    } catch (e) {
      setLoadErr(errText(e));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const create = async () => {
    if (busy) return;
    setBusy("new");
    setErr(null);
    try {
      const r = await api<{ key: string; label: string }>("/api/keys", { method: "POST", body: JSON.stringify({ label: label.trim() || undefined }) });
      setFresh(r);
      setLabel("");
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (prefix: string) => {
    setBusy(prefix);
    setErr(null);
    try {
      await api(`/api/keys/${encodeURIComponent(prefix)}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="panel warp-card" aria-labelledby="keys-h">
      <div className="panel-head">
        <h2 id="keys-h">{t("account.keys.title")}</h2>
        <a className="btn btn-q" href="/agents">{t("account.keys.docs")}</a>
      </div>
      <p className="muted">{t("account.keys.body")}</p>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <label className="label" htmlFor="key-label" style={{ position: "absolute", left: -9999 }}>{t("account.keys.labelField")}</label>
        <input id="key-label" className="input" maxLength={40} placeholder={t("account.keys.placeholder")} value={label} onChange={(e) => setLabel(e.target.value)} />
        <button type="submit" className="btn btn-p" disabled={busy === "new"}>
          {busy === "new" ? t("account.keys.creating") : t("account.keys.create")}
        </button>
      </form>
      {fresh && (
        <div className="keybox" role="status">
          <b>{t("account.keys.once")}</b>
          <code>{fresh.key}</code>
          <div className="row-act">
            <CopyButton text={fresh.key} label={t("account.keys.copy")} />
            <button type="button" className="btn btn-q" onClick={() => setFresh(null)}>{t("account.keys.saved")}</button>
          </div>
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      {loadErr ? (
        <p className="error" role="alert">{loadErr} <button type="button" className="btn btn-q btn-sm" onClick={() => void load()}>{t("account.retry")}</button></p>
      ) : keys == null ? (
        <div className="skeleton" style={{ height: 48, marginTop: 14 }} />
      ) : keys.length === 0 ? (
        <p className="empty">{t("account.keys.none")}</p>
      ) : (
        <ul className="row-list" style={{ marginTop: 14 }}>
          {keys.map((k) => (
            <li key={k.prefix}>
              <div className="row-main">
                <b>{k.label}</b>
                <span className="muted num">{k.prefix}… · {new Date(k.createdAt).toLocaleDateString()}</span>
              </div>
              <div className="row-act">
                <ConfirmButton label={t("account.keys.revoke")} confirm={t("account.keys.revokeSure")} busy={busy === k.prefix} onConfirm={() => void revoke(k.prefix)} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
