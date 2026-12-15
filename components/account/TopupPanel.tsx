"use client";
// The money path. Pick a token and a dollar amount, see the exact amount the
// order asks for, then: build the transfer -> simulate it (stop on any reason)
// -> the wallet signs and sends -> poll the server until it credits.
import { useCallback, useEffect, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { api, buildTopupTx, simulate, type TopupOrder } from "@/lib/client/pay";
import { formatMicro } from "@/lib/client/format";
import { useAccount, type Account } from "@/components/useAccount";
import { useT } from "@/components/i18n";
import type { Key } from "@/lib/i18n";
import { errText, solscanTx, useCluster } from "./ui";

const MIN = 1;
const MAX = 500;
const QUICK = [1, 5, 20];
const POLL_MS = 3000;
const POLL_FOR_MS = 3 * 60_000;

type Step = "idle" | "quoting" | "quoted" | "building" | "simulating" | "signing" | "waiting" | "credited" | "late" | "expired";

interface CheckReply {
  status: "credited" | "waiting" | "expired";
  creditMicro?: string;
  signature?: string;
  reason?: string;
}

/** Order atoms to the exact token amount, as a string (no float maths). */
export function atomsToToken(atoms: string, token: "SOL" | "USDC"): string {
  const dec = token === "SOL" ? 9 : 6;
  const a = BigInt(atoms);
  const base = 10n ** BigInt(dec);
  const frac = (a % base).toString().padStart(dec, "0").replace(/0+$/, "");
  return `${a / base}${frac ? `.${frac}` : ""}`;
}

/** Plain words for what a wallet error means. */
function walletError(e: unknown): { key: Key; detail?: string } {
  const msg = errText(e);
  const all = `${msg} ${(e as { error?: { message?: string } })?.error?.message ?? ""}`;
  if (/reject|declin|cancel|denied|closed/i.test(all)) return { key: "account.topup.err.refused" };
  if (/blockhash|cluster|network|genesis/i.test(all)) return { key: "account.topup.err.cluster" };
  if (/insufficient|not enough|0x1\b/i.test(all)) return { key: "account.topup.err.empty" };
  return { key: "account.topup.err.wallet", detail: msg };
}

function parseUsd(raw: string): number | null {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw.trim())) return null;
  const n = Number(raw);
  return n >= MIN && n <= MAX ? n : null;
}

export function TopupPanel({ account }: { account: Account }) {
  const t = useT();
  const { connection } = useConnection();
  const { publicKey, sendTransaction, connecting } = useWallet();
  const { setVisible } = useWalletModal();
  const { refresh } = useAccount();
  const cluster = useCluster();

  const [token, setToken] = useState<"SOL" | "USDC">("USDC");
  const [usdRaw, setUsdRaw] = useState("5");
  const [order, setOrder] = useState<TopupOrder | null>(null);
  const [orderUsd, setOrderUsd] = useState<number | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<{ key: Key; detail?: string } | null>(null);
  const [sig, setSig] = useState<string | null>(null);
  const [credit, setCredit] = useState<string | null>(null);
  const [waitReason, setWaitReason] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const busy = useRef(false);
  const pollStart = useRef(0);

  const usd = parseUsd(usdRaw);
  const working = step === "quoting" || step === "building" || step === "simulating" || step === "signing";
  const locked = working || step === "waiting" || step === "late";
  const wrongWallet = !!publicKey && publicKey.toBase58() !== account.wallet;

  // A new amount or token needs a new quote.
  const pick = (fn: () => void) => {
    if (locked) return;
    fn();
    setOrder(null);
    setOrderUsd(null);
    setError(null);
    if (step !== "idle") setStep("idle");
  };

  const review = async () => {
    if (busy.current || usd == null) return;
    busy.current = true;
    setError(null);
    setStep("quoting");
    try {
      const o = await api<Omit<TopupOrder, "amountAtoms"> & { amountAtoms: string | number }>("/api/topups", { method: "POST", body: JSON.stringify({ token, usd }) });
      setOrder({ ...o, amountAtoms: String(o.amountAtoms) });
      setOrderUsd(usd);
      setStep("quoted");
    } catch (e) {
      setError({ key: "account.topup.err.server", detail: errText(e) });
      setStep("idle");
    } finally {
      busy.current = false;
    }
  };

  const handleCheck = useCallback(
    (r: CheckReply) => {
      if (r.status === "credited") {
        setCredit(r.creditMicro ?? null);
        if (r.signature) setSig(r.signature);
        setStep("credited");
        void refresh();
        return true;
      }
      if (r.status === "expired") {
        setStep("expired");
        return true;
      }
      setWaitReason(r.reason ?? null);
      return false;
    },
    [refresh],
  );

  const send = async () => {
    if (busy.current || !order) return;
    if (!publicKey) return setVisible(true);
    if (wrongWallet) return setError({ key: "account.topup.err.otherWallet" });
    busy.current = true;
    setError(null);
    try {
      setStep("building");
      let tx;
      try {
        tx = await buildTopupTx(connection, publicKey, order);
        setStep("simulating");
        const reason = await simulate(connection, tx);
        if (reason) {
          // Simulation says it would fail: nothing goes to the wallet.
          setError({ key: "account.topup.err.sim", detail: reason });
          setStep("quoted");
          return;
        }
      } catch (e) {
        setError({ key: "account.topup.err.rpc", detail: errText(e) });
        setStep("quoted");
        return;
      }
      setStep("signing");
      let signature: string;
      try {
        signature = await sendTransaction(tx, connection);
      } catch (e) {
        setError(walletError(e));
        setStep("quoted");
        return;
      }
      setSig(signature);
      pollStart.current = Date.now();
      setStep("waiting");
    } finally {
      busy.current = false;
    }
  };

  // Poll every 3 s for up to 3 minutes after the wallet sent it.
  useEffect(() => {
    if (step !== "waiting" || !order) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop) return;
      try {
        const r = await api<CheckReply>(`/api/topups/${order.id}`, { cache: "no-store" });
        if (stop || handleCheck(r)) return;
      } catch {
        // A failed check is retried on the next tick.
      }
      if (Date.now() - pollStart.current >= POLL_FOR_MS) {
        if (!stop) setStep("late");
        return;
      }
      timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [step, order, handleCheck]);

  const checkAgain = async () => {
    if (!order || checking) return;
    setChecking(true);
    try {
      handleCheck(await api<CheckReply>(`/api/topups/${order.id}`, { cache: "no-store" }));
    } catch (e) {
      setWaitReason(errText(e));
    } finally {
      setChecking(false);
    }
  };

  const reset = () => {
    setOrder(null);
    setOrderUsd(null);
    setSig(null);
    setCredit(null);
    setWaitReason(null);
    setError(null);
    setStep("idle");
  };

  const exact = order ? atomsToToken(order.amountAtoms, order.token) : null;
  const sendSteps: { s: Step; k: Key }[] = [
    { s: "building", k: "account.topup.step.build" },
    { s: "simulating", k: "account.topup.step.sim" },
    { s: "signing", k: "account.topup.step.sign" },
    { s: "waiting", k: "account.topup.step.wait" },
  ];
  const order_ = ["building", "simulating", "signing", "waiting", "late", "credited"];
  const at = order_.indexOf(step);

  return (
    <section className="panel warp-card" id="topup" aria-labelledby="topup-h">
      <div className="panel-head">
        <h2 id="topup-h">{t("account.topup.title")}</h2>
        <span className="muted">{t("account.topup.range", { min: MIN, max: MAX })}</span>
      </div>

      <div className="seg" role="group" aria-label={t("account.topup.payWith")}>
        {(["USDC", "SOL"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={token === k} disabled={locked} onClick={() => pick(() => setToken(k))}>
            {k}
          </button>
        ))}
      </div>

      <div className="field">
        <label className="label" htmlFor="topup-usd">{t("account.topup.amount")}</label>
        <div className="usd-in">
          <span>$</span>
          <input
            id="topup-usd"
            className="input"
            inputMode="decimal"
            autoComplete="off"
            value={usdRaw}
            disabled={locked}
            aria-invalid={usd == null}
            aria-describedby="topup-usd-hint"
            onChange={(e) => pick(() => setUsdRaw(e.target.value.replace(/[^\d.]/g, "")))}
          />
        </div>
        <div className="chips" style={{ marginTop: 10 }}>
          {QUICK.map((q) => (
            <button key={q} type="button" className="chip" aria-pressed={usdRaw === String(q)} disabled={locked} onClick={() => pick(() => setUsdRaw(String(q)))}>
              ${q}
            </button>
          ))}
        </div>
        <p id="topup-usd-hint" className={usd == null ? "hint error" : "hint"}>
          {usd == null ? t("account.topup.badAmount", { min: MIN, max: MAX }) : token === "USDC" ? t("account.topup.usdcNote") : t("account.topup.solNote")}
        </p>
      </div>

      {order && exact && (
        <div className="quote" aria-live="polite">
          <span className="label">{t("account.topup.youSend")}</span>
          <div className="quote-big">
            {exact} {order.token}
          </div>
          <p className="muted" style={{ margin: "6px 0 0" }}>
            {t("account.topup.forCredit", { usd: (orderUsd ?? 0).toFixed(2) })}
            {order.token === "SOL" ? ` ${t("account.topup.solPrice")}` : ""}
          </p>
        </div>
      )}

      {error && (
        <div className="err-box" role="alert" style={{ marginTop: 16 }}>
          <b>{t(error.key)}</b>
          {error.detail && <div className="muted" style={{ marginTop: 4 }}>{error.detail}</div>}
        </div>
      )}

      {at >= 0 && step !== "credited" && (
        <ol className="progress" aria-live="polite">
          {sendSteps.map((x, i) => (
            <li key={x.s} data-s={i < at ? "done" : i === at || (x.s === "waiting" && step === "late") ? "now" : "todo"}>
              <span className="dot" />
              {t(x.k)}
            </li>
          ))}
        </ol>
      )}

      {sig && (
        <p className="sig" style={{ marginTop: 14 }}>
          {t("account.topup.signature")}{" "}
          <a href={solscanTx(sig, cluster)} target="_blank" rel="noreferrer">
            {sig.slice(0, 16)}…{sig.slice(-8)} ({t("account.topup.solscan")})
          </a>
        </p>
      )}

      {step === "credited" && (
        <div className="ok-box" role="status" style={{ marginTop: 14 }}>
          <b>{t("account.topup.credited", { amount: formatMicro(credit) })}</b>
        </div>
      )}
      {step === "late" && (
        <div className="notice" role="status" style={{ marginTop: 14 }}>
          {t("account.topup.late")}
          {waitReason && <div className="muted" style={{ marginTop: 4 }}>{waitReason}</div>}
        </div>
      )}
      {step === "expired" && (
        <div className="err-box" role="status" style={{ marginTop: 14 }}>
          {t("account.topup.expired")}
        </div>
      )}

      <div className="actions">
        {(step === "idle" || step === "quoting") && (
          <button type="button" className="btn btn-p" onClick={() => void review()} disabled={usd == null || step === "quoting"}>
            {step === "quoting" ? t("account.topup.quoting") : t("account.topup.review")}
          </button>
        )}
        {order && (step === "quoted" || working) && step !== "quoting" && (
          <>
            {!publicKey ? (
              <button type="button" className="btn btn-p" onClick={() => setVisible(true)} disabled={connecting}>
                {t("account.topup.connect")}
              </button>
            ) : (
              <button type="button" className="btn btn-p" onClick={() => void send()} disabled={working || wrongWallet}>
                {working ? t("account.topup.sending") : t("account.topup.send", { amount: `${exact} ${order.token}` })}
              </button>
            )}
            <button type="button" className="btn btn-q" onClick={reset} disabled={working}>
              {t("account.topup.change")}
            </button>
          </>
        )}
        {(step === "late" || step === "waiting") && (
          <button type="button" className="btn btn-s" onClick={() => void checkAgain()} disabled={checking}>
            {checking ? t("account.topup.checking") : t("account.topup.checkAgain")}
          </button>
        )}
        {(step === "credited" || step === "expired" || step === "late") && (
          <button type="button" className="btn btn-q" onClick={reset}>
            {t("account.topup.again")}
          </button>
        )}
      </div>
      {wrongWallet && <p className="error" style={{ marginTop: 10 }}>{t("account.topup.err.otherWallet")}</p>}
      {cluster !== "mainnet" && cluster !== "unknown" && <p className="hint">{t("account.topup.testNetwork", { cluster })}</p>}
    </section>
  );
}
