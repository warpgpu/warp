"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/pay";
import { formatMicro, short } from "@/lib/client/format";
import { useAccount, type Account } from "@/components/useAccount";
import { useT } from "@/components/i18n";
import { Backdrop, Gate, Roll, errText, solscanTx, useCluster } from "./ui";
import { TopupPanel, atomsToToken } from "./TopupPanel";
import { ApiKeys } from "./ApiKeys";
import { SavedSetups } from "./SavedSetups";

export function AccountPage() {
  return (
    <main className="page acct">
      <Backdrop />
      <Gate title="account.gate.title">{(a) => <AccountBody account={a} />}</Gate>
    </main>
  );
}

function AccountBody({ account }: { account: Account }) {
  const t = useT();
  const router = useRouter();
  const { signOut } = useAccount();
  const [leaving, setLeaving] = useState(false);
  const running = account.machines.filter((m) => m.status === "running").length;

  // Jump to the top-up panel when the URL asks for it.
  useEffect(() => {
    if (window.location.hash === "#topup") document.getElementById("topup")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <>
      <header className="page-head">
        <h1 className="warp-in">{t("account.title")}</h1>
        <p className="muted">
          {t("account.signedInAs")} <span className="num" title={account.wallet}>{short(account.wallet)}</span>
          {account.holder && <> · <span className="tag tag-ok">{t("account.holder")}</span></>}
        </p>
      </header>

      <div className="acct-top">
        <div className="acct-stack">
          <section className="panel warp-card" aria-labelledby="bal-h">
            <h2 id="bal-h" className="label" style={{ fontSize: 15, fontWeight: 500 }}>{t("account.balance")}</h2>
            <div className="bal"><Roll value={formatMicro(account.balanceMicro)} /></div>
            <div className="bal-row">
              {account.testCredit && <span className="tag tag-warn">{t("account.testCredit")}</span>}
              {account.mode === "dry" && <span className="tag">{t("account.modeDry")}</span>}
              {account.mode === "off" && <span className="tag tag-bad">{t("account.modeOff")}</span>}
            </div>
            {account.testCredit && <p className="hint">{t("account.testCreditNote")}</p>}
            <div className="actions">
              <Link href="/machines" className="btn btn-s">
                {running > 0 ? t("account.seeRunning", { n: running }) : t("account.seeMachines")}
              </Link>
              <Link href="/orders" className="btn btn-q">{t("account.seeOrders")}</Link>
            </div>
          </section>
          <Spend account={account} />
        </div>
        <TopupPanel account={account} />
      </div>

      <div className="acct-stack" style={{ marginTop: 22 }}>
        <Topups account={account} />
        <section className="panel warp-card" aria-labelledby="exp-h">
          <div className="panel-head">
            <h2 id="exp-h">{t("account.export.title")}</h2>
          </div>
          <p className="muted">{t("account.export.body")}</p>
          <div className="actions">
            <a className="btn btn-s" href="/api/export?kind=rentals" download>{t("account.export.rentals")}</a>
            <a className="btn btn-s" href="/api/export?kind=ledger" download>{t("account.export.ledger")}</a>
          </div>
        </section>
        <ApiKeys />
        <SavedSetups />
        <section className="panel warp-card">
          <div className="panel-head">
            <h2>{t("account.signOut.title")}</h2>
            <button
              type="button"
              className="btn btn-q"
              disabled={leaving}
              onClick={async () => {
                setLeaving(true);
                await signOut();
                router.push("/");
              }}
            >
              {leaving ? t("account.signOut.going") : t("account.signOut.button")}
            </button>
          </div>
          <p className="muted" style={{ margin: 0 }}>{t("account.signOut.body")}</p>
        </section>
      </div>
    </>
  );
}

function Spend({ account }: { account: Account }) {
  const t = useT();
  const names = new Map(account.machines.map((m) => [m.card, m.cardName]));
  const by = account.spend.byCard.filter((c) => BigInt(c.micro) > 0n);
  const top = by.length ? BigInt(by[0].micro) : 1n;
  return (
    <section className="panel warp-card" aria-labelledby="spend-h">
      <h2 id="spend-h">{t("account.spend.title")}</h2>
      <div className="stats" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        <div className="stat">
          <span className="label">{t("account.spend.month")}</span>
          <div className="stat-v"><Roll value={formatMicro(account.spend.monthMicro)} /></div>
        </div>
        <div className="stat">
          <span className="label">{t("account.spend.allTime")}</span>
          <div className="stat-v"><Roll value={formatMicro(account.spend.allTimeMicro)} /></div>
        </div>
      </div>
      <h3 className="label" style={{ marginTop: 18, fontSize: 15, fontWeight: 500 }}>{t("account.spend.topCards")}</h3>
      {by.length === 0 ? (
        <p className="empty">{t("account.spend.none")}</p>
      ) : (
        <ul className="bars">
          {by.map((c) => (
            <li key={c.card}>
              <span>{names.get(c.card) ?? c.card}</span>
              <span className="num">{formatMicro(c.micro)}</span>
              <span className="bar"><i style={{ width: `${Number((BigInt(c.micro) * 1000n) / top) / 10}%` }} /></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type TopupRow = Account["topups"][number];

function Topups({ account }: { account: Account }) {
  const t = useT();
  const cluster = useCluster();
  const { refresh } = useAccount();
  const [checking, setChecking] = useState<string | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const autoChecked = useRef(false);

  const check = async (id: string, quiet = false) => {
    if (!quiet) setChecking(id);
    try {
      const r = await api<{ status: string; reason?: string }>(`/api/topups/${id}`, { cache: "no-store" });
      if (r.status === "credited" || r.status === "expired") await refresh();
      else if (!quiet) setNote((n) => ({ ...n, [id]: r.reason ?? t("account.topups.notYet") }));
    } catch (e) {
      if (!quiet) setNote((n) => ({ ...n, [id]: errText(e) }));
    } finally {
      if (!quiet) setChecking(null);
    }
  };

  // Open top-ups from the last hour get one look when the page opens, so a
  // payment that landed after the wallet step is credited without a click.
  useEffect(() => {
    if (autoChecked.current) return;
    autoChecked.current = true;
    const hour = Date.now() - 60 * 60_000;
    for (const x of account.topups) if (x.status === "open" && Date.parse(x.created_at) > hour) void check(x.id, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tag = (s: string) => (s === "credited" ? "tag tag-ok" : s === "expired" ? "tag tag-bad" : "tag tag-warn");
  const label = (s: string) => (s === "credited" ? t("account.topups.credited") : s === "expired" ? t("account.topups.expired") : t("account.topups.open"));

  return (
    <section className="panel warp-card" aria-labelledby="tu-h">
      <div className="panel-head">
        <h2 id="tu-h">{t("account.topups.title")}</h2>
        <a href="#topup" className="btn btn-q">{t("account.topups.add")}</a>
      </div>
      {account.topups.length === 0 ? (
        <p className="empty">{t("account.topups.none")}</p>
      ) : (
        <div className="tbl-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t("account.topups.when")}</th>
                <th>{t("account.topups.sent")}</th>
                <th>{t("account.topups.credit")}</th>
                <th>{t("account.topups.status")}</th>
                <th>{t("account.topups.tx")}</th>
              </tr>
            </thead>
            <tbody>
              {account.topups.map((x: TopupRow) => (
                <tr key={x.id}>
                  <td>{new Date(x.created_at).toLocaleString()}</td>
                  <td className="num">{atomsToToken(String(x.amount_atoms), x.token === "SOL" ? "SOL" : "USDC")} {x.token}</td>
                  <td className="num">{x.credit_micro ? formatMicro(x.credit_micro) : "–"}</td>
                  <td><span className={tag(x.status)}>{label(x.status)}</span></td>
                  <td className="wrap">
                    {x.signature ? (
                      <a href={solscanTx(x.signature, cluster)} target="_blank" rel="noreferrer">{x.signature.slice(0, 10)}… {t("account.topup.solscan")}</a>
                    ) : x.status === "open" ? (
                      <>
                        <button type="button" className="btn btn-q btn-sm" onClick={() => void check(x.id)} disabled={checking === x.id}>
                          {checking === x.id ? t("account.topup.checking") : t("account.topup.checkAgain")}
                        </button>
                        {note[x.id] && <div className="hint">{note[x.id]}</div>}
                      </>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

