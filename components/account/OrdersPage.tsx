"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client/pay";
import { SETUPS } from "@/lib/setups";
import { useT } from "@/components/i18n";
import type { Account } from "@/components/useAccount";
import { Backdrop, ConfirmButton, Gate, errText } from "./ui";

interface Card { key: string; name: string; available: number; total: number; usdPerHour: number; holderUsdPerHour: number }
interface Order {
  id: string; kind: "limit" | "alert"; card: string; maxUsdPerHour: number; setup: string | null; capMinutes: number | null;
  status: "open" | "filled" | "cancelled" | "expired"; expiresAt: string; machineId: string | null; webhook: string | null; createdAt: string; filledAt: string | null;
}

/** Setups a limit order can start (lib/orders ORDER_SETUPS). */
const ORDER_SETUP_IDS = ["jupyter", "desktop", "comfyui", "openwebui"];
const CAP_HOURS = [1, 4, 8, 24];
const DAYS = [1, 2, 3, 7];

export function OrdersPage() {
  return (
    <main className="page acct">
      <Backdrop />
      <Gate title="orders.gate.title">{(a) => <Orders account={a} />}</Gate>
    </main>
  );
}

function Orders({ account }: { account: Account }) {
  const t = useT();
  const [cards, setCards] = useState<Card[] | null>(null);
  const [cardsErr, setCardsErr] = useState<string | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [listErr, setListErr] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    try {
      setOrders((await api<{ orders: Order[] }>("/api/orders", { cache: "no-store" })).orders);
      setListErr(null);
    } catch (e) {
      setListErr(errText(e));
    }
  }, []);
  const loadCards = useCallback(async () => {
    try {
      const all = (await api<{ cards: Card[] }>("/api/gpus", { cache: "no-store" })).cards;
      // The feed can list a card twice; keep the first of each key.
      setCards(all.filter((c, i) => all.findIndex((x) => x.key === c.key) === i));
      setCardsErr(null);
    } catch (e) {
      setCardsErr(errText(e));
    }
  }, []);
  useEffect(() => {
    void loadOrders();
    void loadCards();
  }, [loadOrders, loadCards]);

  return (
    <>
      <header className="page-head">
        <h1 className="warp-in">{t("orders.title")}</h1>
        <p className="muted">{t("orders.body")}</p>
      </header>
      <div className="acct-stack">
        <NewOrder cards={cards} cardsErr={cardsErr} retryCards={loadCards} holder={account.holder} onPlaced={loadOrders} />
        <OrderList orders={orders} err={listErr} reload={loadOrders} cards={cards} />
      </div>
    </>
  );
}

function NewOrder({ cards, cardsErr, retryCards, holder, onPlaced }: { cards: Card[] | null; cardsErr: string | null; retryCards: () => void; holder: boolean; onPlaced: () => Promise<void> }) {
  const t = useT();
  const [kind, setKind] = useState<"limit" | "alert">("limit");
  const [card, setCard] = useState("");
  const [price, setPrice] = useState("");
  const [setup, setSetup] = useState("jupyter");
  const [capHours, setCapHours] = useState("1");
  const [days, setDays] = useState(1);
  const [webhook, setWebhook] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    if (!card && cards?.length) setCard(cards[0].key);
  }, [cards, card]);

  const sel = cards?.find((c) => c.key === card);
  const now = sel ? (holder ? sel.holderUsdPerHour : sel.usdPerHour) : null;
  const priceN = Number(price);
  const priceOk = /^\d{1,4}(\.\d{1,4})?$/.test(price.trim()) && priceN > 0 && priceN <= 1000;
  const capN = Number(capHours);
  const capOk = kind === "alert" || (Number.isFinite(capN) && capN * 60 >= 1 && capN <= 168);
  const hookOk = kind === "limit" || webhook.trim() === "" || /^https:\/\/\S+$/.test(webhook.trim());

  const place = async () => {
    if (busy || !priceOk || !capOk || !hookOk || !card) return;
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await api("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          kind,
          card,
          maxUsdPerHour: priceN,
          setup: kind === "limit" ? setup : null,
          capMinutes: kind === "limit" ? Math.round(capN * 60) : null,
          hours: days * 24,
          webhook: kind === "alert" && webhook.trim() ? webhook.trim() : null,
        }),
      });
      setOk(kind === "limit" ? t("orders.placed.limit") : t("orders.placed.alert"));
      setPrice("");
      await onPlaced();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel warp-card" aria-labelledby="new-h">
      <h2 id="new-h">{t("orders.new.title")}</h2>
      <div className="seg" role="group" aria-label={t("orders.new.kind")}>
        <button type="button" aria-pressed={kind === "limit"} onClick={() => setKind("limit")}>{t("orders.kind.limit")}</button>
        <button type="button" aria-pressed={kind === "alert"} onClick={() => setKind("alert")}>{t("orders.kind.alert")}</button>
      </div>
      <p className="hint">{kind === "limit" ? t("orders.kind.limitNote") : t("orders.kind.alertNote")}</p>

      <form
        className="form-grid"
        style={{ marginTop: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          void place();
        }}
      >
        <div>
          <label className="label" htmlFor="o-card">{t("orders.new.card")}</label>
          {cardsErr ? (
            <p className="error">{cardsErr} <button type="button" className="btn btn-q btn-sm" onClick={retryCards}>{t("account.retry")}</button></p>
          ) : cards == null ? (
            <div className="skeleton" style={{ height: 48 }} />
          ) : (
            <select id="o-card" className="select" value={card} onChange={(e) => setCard(e.target.value)}>
              {cards.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name} · ${(holder ? c.holderUsdPerHour : c.usdPerHour).toFixed(2)}/h · {c.available}/{c.total} {t("orders.new.free")}
                </option>
              ))}
            </select>
          )}
          {now != null && <p className="hint">{t("orders.new.now", { price: now.toFixed(4) })}</p>}
        </div>
        <div>
          <label className="label" htmlFor="o-price">{t("orders.new.price")}</label>
          <div className="usd-in">
            <span>$</span>
            <input id="o-price" className="input" inputMode="decimal" autoComplete="off" value={price} aria-invalid={price !== "" && !priceOk} placeholder={now != null ? (now * 0.9).toFixed(2) : ""} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))} />
          </div>
          <p className={price !== "" && !priceOk ? "hint error" : "hint"}>
            {price !== "" && !priceOk ? t("orders.new.badPrice") : now != null && priceOk && priceN >= now ? t("orders.new.atOrAbove") : t("orders.new.priceNote")}
          </p>
        </div>

        {kind === "limit" && (
          <>
            <div>
              <label className="label" htmlFor="o-setup">{t("orders.new.setup")}</label>
              <select id="o-setup" className="select" value={setup} onChange={(e) => setSetup(e.target.value)}>
                {SETUPS.filter((s) => ORDER_SETUP_IDS.includes(s.id)).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="o-cap">{t("orders.new.cap")}</label>
              <input id="o-cap" className="input" inputMode="decimal" value={capHours} aria-invalid={!capOk} onChange={(e) => setCapHours(e.target.value.replace(/[^\d.]/g, ""))} />
              <div className="chips" style={{ marginTop: 8 }}>
                {CAP_HOURS.map((h) => (
                  <button key={h} type="button" className="chip" aria-pressed={capHours === String(h)} onClick={() => setCapHours(String(h))}>{h} h</button>
                ))}
              </div>
              <p className={capOk ? "hint" : "hint error"}>{t("orders.new.capNote")}</p>
            </div>
          </>
        )}

        <div className={kind === "limit" ? "full" : ""}>
          <span className="label" id="o-days">{t("orders.new.expires")}</span>
          <div className="chips" role="group" aria-labelledby="o-days">
            {DAYS.map((d) => (
              <button key={d} type="button" className="chip" aria-pressed={days === d} onClick={() => setDays(d)}>
                {t(d === 1 ? "orders.new.day" : "orders.new.days", { n: d })}
              </button>
            ))}
          </div>
        </div>

        {kind === "alert" && (
          <div>
            <label className="label" htmlFor="o-hook">{t("orders.new.webhook")}</label>
            <input id="o-hook" className="input" type="url" placeholder="https://" value={webhook} aria-invalid={!hookOk} onChange={(e) => setWebhook(e.target.value)} />
            <p className={hookOk ? "hint" : "hint error"}>{t("orders.new.webhookNote")}</p>
          </div>
        )}

        <div className="full actions" style={{ marginTop: 0 }}>
          <button type="submit" className="btn btn-p" disabled={busy || !priceOk || !capOk || !hookOk || !card}>
            {busy ? t("orders.new.placing") : kind === "limit" ? t("orders.new.placeLimit") : t("orders.new.placeAlert")}
          </button>
        </div>
      </form>
      {err && <div className="err-box" role="alert" style={{ marginTop: 14 }}>{err}</div>}
      {ok && <div className="ok-box" role="status" style={{ marginTop: 14 }}>{ok}</div>}
    </section>
  );
}

function OrderList({ orders, err, reload, cards }: { orders: Order[] | null; err: string | null; reload: () => Promise<void>; cards: Card[] | null }) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [actErr, setActErr] = useState<string | null>(null);
  const names = new Map((cards ?? []).map((c) => [c.key, c.name]));

  const act = async (id: string, path: string, method: string, body?: unknown) => {
    setBusy(id);
    setActErr(null);
    try {
      await api(path, { method, body: body ? JSON.stringify(body) : undefined });
      await reload();
    } catch (e) {
      setActErr(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const tag = (s: Order["status"]) => (s === "open" ? "tag tag-warn" : s === "filled" ? "tag tag-ok" : "tag");

  return (
    <section className="panel warp-card" aria-labelledby="ol-h">
      <div className="panel-head">
        <h2 id="ol-h">{t("orders.list.title")}</h2>
      </div>
      {actErr && <p className="error" role="alert">{actErr}</p>}
      {err ? (
        <p className="error" role="alert">{err} <button type="button" className="btn btn-q btn-sm" onClick={() => void reload()}>{t("account.retry")}</button></p>
      ) : orders == null ? (
        <div className="skeleton" style={{ height: 120 }} />
      ) : orders.length === 0 ? (
        <p className="empty">{t("orders.list.none")}</p>
      ) : (
        <ul className="row-list">
          {orders.map((o) => {
            const open = o.status === "open";
            const room = Date.parse(o.expiresAt) < Date.now() + 6 * 86_400_000;
            return (
              <li key={o.id}>
                <div className="row-main">
                  <b>
                    {o.kind === "limit" ? t("orders.kind.limit") : t("orders.kind.alert")} · {names.get(o.card) ?? o.card} · {t("orders.list.atOrUnder", { price: o.maxUsdPerHour.toFixed(4) })}
                  </b>
                  <span className="muted">
                    {o.kind === "limit" && o.setup && <>{SETUPS.find((s) => s.id === o.setup)?.name ?? o.setup} · {t("orders.list.cap", { h: ((o.capMinutes ?? 0) / 60).toFixed(o.capMinutes && o.capMinutes % 60 ? 2 : 0) })} · </>}
                    {open ? t("orders.list.expires", { at: new Date(o.expiresAt).toLocaleString() }) : o.filledAt ? t("orders.list.filledAt", { at: new Date(o.filledAt).toLocaleString() }) : new Date(o.createdAt).toLocaleString()}
                    {o.webhook && <> · {t("orders.list.webhook")}</>}
                  </span>
                </div>
                <div className="row-act">
                  <span className={tag(o.status)}>{t(`orders.status.${o.status}` as const)}</span>
                  {o.machineId && <Link className="btn btn-s btn-sm" href={`/m/${o.machineId}`}>{t("orders.list.machine")}</Link>}
                  {open && room && (
                    <button type="button" className="btn btn-q" disabled={busy === o.id} onClick={() => void act(o.id, `/api/orders/${o.id}/extend`, "POST", { hours: 24 })}>
                      {t("orders.list.extend")}
                    </button>
                  )}
                  {open && <ConfirmButton label={t("orders.list.cancel")} confirm={t("orders.list.cancelSure")} busy={busy === o.id} onConfirm={() => void act(o.id, `/api/orders/${o.id}`, "DELETE")} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
