"use client";
// Small pieces shared by the signed-in pages: the sign-in gate, the rolling
// number, the copy button, the quiet tunnel backdrop and a few helpers.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { useAccount, type Account } from "@/components/useAccount";
import { WalletButton } from "@/components/WalletButton";
import { useT } from "@/components/i18n";
import type { Key } from "@/lib/i18n";
import "./pages.css";

/** Renders children only for a signed-in account; otherwise the connect panel. */
export function Gate({ title, children }: { title: Key; children: (a: Account) => ReactNode }) {
  const { account, loading, error } = useAccount();
  const t = useT();
  if (loading)
    return (
      <div className="acct-gate" aria-busy="true">
        <div className="skeleton" style={{ height: 56, width: "min(520px, 90%)" }} />
        <div className="skeleton" style={{ height: 22, width: "min(380px, 80%)", marginTop: 18 }} />
      </div>
    );
  if (!account)
    return (
      <div className="acct-gate">
        <h1 className="warp-in">{t(title)}</h1>
        <p className="muted">{t("account.gate.body")}</p>
        <WalletButton big />
        {error && <p className="error" role="alert" style={{ marginTop: 16 }}>{error}</p>}
      </div>
    );
  return <>{children(account)}</>;
}

/** A number whose digits roll into place when it changes. Text other than digits sits still. */
export function Roll({ value, className }: { value: string; className?: string }) {
  return (
    <span className={`roll-n ${className ?? ""}`} aria-label={value} role="text">
      {value.split("").map((ch, i) =>
        /\d/.test(ch) ? (
          <span key={`${value.length - i}`} className="roll-d" aria-hidden="true">
            <span className="roll-s" style={{ transform: `translateY(-${Number(ch) * 10}%)` }}>
              {"0123456789".split("").map((d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          </span>
        ) : (
          <span key={`${value.length - i}`} aria-hidden="true">{ch}</span>
        ),
      )}
    </span>
  );
}

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1600);
    } catch {
      // Clipboard refused (insecure context): leave the text selectable instead.
    }
  }, [text]);
  return (
    <button type="button" className="btn btn-q" onClick={() => void copy()} aria-live="polite">
      {done ? t("account.copied") : (label ?? t("account.copy"))}
    </button>
  );
}

/** A quiet CSS version of the warp tunnel behind the signed-in pages. */
export function Backdrop() {
  return <div className="acct-backdrop" aria-hidden="true" />;
}

/** The current time, ticking every `ms`. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(i);
  }, [ms]);
  return now;
}

const GENESIS: Record<string, "mainnet" | "devnet" | "testnet"> = {
  "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d": "mainnet",
  EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG: "devnet",
  "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY": "testnet",
};

let genesis: { endpoint: string; p: Promise<string | null> } | null = null;

/** Which Solana network the site's RPC is on, for Solscan links and the network check. Asked once per page load. */
export function useCluster() {
  const { connection } = useConnection();
  const [cluster, setCluster] = useState<"mainnet" | "devnet" | "testnet" | "unknown">("unknown");
  useEffect(() => {
    let live = true;
    if (!genesis || genesis.endpoint !== connection.rpcEndpoint)
      genesis = { endpoint: connection.rpcEndpoint, p: connection.getGenesisHash().catch(() => null) };
    void genesis.p.then((h) => live && setCluster((h && GENESIS[h]) || "unknown"));
    return () => {
      live = false;
    };
  }, [connection]);
  return cluster;
}

export function solscanTx(sig: string, cluster: string) {
  return `https://solscan.io/tx/${sig}${cluster === "devnet" || cluster === "testnet" ? `?cluster=${cluster}` : ""}`;
}

/** Runs `fn` now and then every `ms` while `on` is true; never two at once. */
export function usePoll(fn: () => Promise<void>, ms: number | null) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (ms == null) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        await ref.current();
      } finally {
        if (!stop) timer = setTimeout(tick, ms);
      }
    };
    timer = setTimeout(tick, ms);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [ms]);
}

/** Two-step confirm for things that can't be undone. */
export function ConfirmButton({ label, confirm, onConfirm, busy }: { label: string; confirm: string; onConfirm: () => void; busy?: boolean }) {
  const t = useT();
  const [ask, setAsk] = useState(false);
  if (!ask)
    return (
      <button type="button" className="btn btn-q" onClick={() => setAsk(true)} disabled={busy}>
        {label}
      </button>
    );
  return (
    <span className="confirm-inline">
      <button type="button" className="btn btn-danger btn-sm" onClick={() => { setAsk(false); onConfirm(); }} disabled={busy}>
        {confirm}
      </button>
      <button type="button" className="btn btn-q" onClick={() => setAsk(false)}>
        {t("account.cancel")}
      </button>
    </span>
  );
}

export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
