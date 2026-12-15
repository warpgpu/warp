// Limit orders ("rent this card when my price drops to X") and price alerts
// ("tell me when it does"). The sweep calls fillOrders() every few minutes.
//
// Prices here are always the renter's price (Akash list price plus our
// markup), never the Akash list price, so the number a renter types is the
// number they pay.
import { randomBytes } from "node:crypto";
import type { Sql } from "@/lib/db";
import { ensureAccount } from "@/lib/billing/ledger";
import { startMachine, UserError, type StartInput } from "@/lib/machines";
import { market, type Card } from "@/lib/market/gpus";
import { isHolder } from "@/lib/holders";
import type { SetupId } from "@/lib/setups";

export const MAX_DAYS = 7;
export const MAX_OPEN_PER_WALLET = 20;
const WEBHOOK_TIMEOUT_MS = 5000;
/** Setups an order can start: the ones that need nothing more than the setup name. */
export const ORDER_SETUPS: SetupId[] = ["jupyter", "desktop", "comfyui", "openwebui"];
const KEY_RE = /^[a-z0-9]{1,20}\/\d{1,4}Gi$/;

export type OrderKind = "limit" | "alert";

export interface OrderRow {
  id: string;
  wallet: string;
  kind: OrderKind;
  gpu_key: string;
  max_micro_per_hour: bigint;
  setup: string | null;
  cap_seconds: number | null;
  status: "open" | "filled" | "cancelled" | "expired";
  expires_at: Date;
  machine_id: string | null;
  webhook: string | null;
  created_at: Date;
  filled_at: Date | null;
}

export interface PlaceInput {
  kind: OrderKind;
  card: string; // "a100/80Gi"
  maxUsdPerHour: number;
  setup?: string | null;
  capMinutes?: number | null;
  hours?: number | null; // how long the order stays open; default 24
  webhook?: string | null;
}

/** True for an https URL that does not point at this machine or a private network. */
export function safeWebhook(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || raw.length > 500) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".internal") || h.endsWith(".local")) return false;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return false;
  if (h.includes(":")) return false; // IPv6 literals: refuse rather than sort out which are private
  return true;
}

export async function placeOrder(sql: Sql, wallet: string, input: PlaceInput, now = new Date()): Promise<OrderRow> {
  if (input.kind !== "limit" && input.kind !== "alert") throw new UserError("Pick a kind: limit (rent) or alert (tell me).");
  if (typeof input.card !== "string" || !KEY_RE.test(input.card)) throw new UserError("Pick a card, for example a100/80Gi.");
  const usd = Number(input.maxUsdPerHour);
  if (!Number.isFinite(usd) || usd <= 0 || usd > 1000) throw new UserError("Set a price per hour between $0 and $1,000.");
  const maxMicro = BigInt(Math.round(usd * 1e6));

  let setup: string | null = null;
  let capSeconds: number | null = null;
  if (input.kind === "limit") {
    if (!input.setup || !ORDER_SETUPS.includes(input.setup as SetupId))
      throw new UserError(`Pick a setup for the order: ${ORDER_SETUPS.join(", ")}.`);
    setup = input.setup;
    const cap = Number(input.capMinutes);
    if (!Number.isFinite(cap) || cap < 1 || cap > 7 * 24 * 60) throw new UserError("Set a time limit for the rental, from 1 minute to 7 days.");
    capSeconds = Math.round(cap * 60);
  }

  const hours = input.hours == null ? 24 : Number(input.hours);
  if (!Number.isFinite(hours) || hours <= 0 || hours > MAX_DAYS * 24) throw new UserError(`An order can stay open from 1 hour to ${MAX_DAYS} days.`);
  const expires = new Date(now.getTime() + hours * 3_600_000);

  const webhook = input.webhook ? String(input.webhook).trim() : null;
  if (webhook && !safeWebhook(webhook)) throw new UserError("The webhook must be a public https:// address.");

  await ensureAccount(sql, wallet);
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM orders WHERE wallet = ${wallet} AND status = 'open'`;
  if (n >= MAX_OPEN_PER_WALLET) throw new UserError(`You can have ${MAX_OPEN_PER_WALLET} open orders. Cancel one first.`);

  const id = `o_${randomBytes(6).toString("hex")}`;
  const [row] = await sql<OrderRow[]>`
    INSERT INTO orders (id, wallet, kind, gpu_key, max_micro_per_hour, setup, cap_seconds, expires_at, webhook, created_at)
    VALUES (${id}, ${wallet}, ${input.kind}, ${input.card}, ${maxMicro.toString()}, ${setup}, ${capSeconds}, ${expires}, ${webhook}, ${now})
    RETURNING *`;
  return row;
}

export async function listOrders(sql: Sql, wallet: string, limit = 100): Promise<OrderRow[]> {
  return sql<OrderRow[]>`SELECT * FROM orders WHERE wallet = ${wallet} ORDER BY created_at DESC LIMIT ${Math.min(500, Math.max(1, limit))}`;
}

/** Cancels an open order. Throws when it is not an open order of this wallet. */
export async function cancelOrder(sql: Sql, wallet: string, id: string): Promise<OrderRow> {
  const [row] = await sql<OrderRow[]>`
    UPDATE orders SET status = 'cancelled' WHERE id = ${id} AND wallet = ${wallet} AND status = 'open' RETURNING *`;
  if (!row) throw new UserError("That isn't an open order on this account.");
  return row;
}

/** Keeps an open order open `hours` longer, up to 7 days from now. */
export async function extendOrder(sql: Sql, wallet: string, id: string, hours: number, now = new Date()): Promise<OrderRow> {
  const h = Number(hours);
  if (!Number.isFinite(h) || h <= 0 || h > MAX_DAYS * 24) throw new UserError(`Extend by 1 hour to ${MAX_DAYS} days.`);
  const ceiling = new Date(now.getTime() + MAX_DAYS * 86_400_000);
  const [row] = await sql<OrderRow[]>`
    UPDATE orders SET expires_at = least(expires_at + make_interval(secs => ${h * 3600}), ${ceiling}::timestamptz)
    WHERE id = ${id} AND wallet = ${wallet} AND status = 'open' AND expires_at > ${now}
    RETURNING *`;
  if (!row) throw new UserError("That isn't an open order on this account.");
  return row;
}

/** JSON-safe order for the API. */
export function orderJson(o: OrderRow) {
  return {
    id: o.id, kind: o.kind, card: o.gpu_key, maxUsdPerHour: Number(o.max_micro_per_hour) / 1e6,
    setup: o.setup, capMinutes: o.cap_seconds != null ? o.cap_seconds / 60 : null, status: o.status,
    expiresAt: o.expires_at, machineId: o.machine_id, webhook: o.webhook, createdAt: o.created_at, filledAt: o.filled_at,
  };
}

export interface FillDeps {
  market?: () => Promise<{ cards: Card[] }>;
  start?: (sql: Sql, wallet: string, input: StartInput) => Promise<{ id: string }>;
  holder?: (wallet: string) => Promise<boolean>;
  post?: typeof fetch;
}

export interface FillResult {
  expired: number;
  filled: number;
  alerts: number;
  failed: number; // limit orders whose start was refused this sweep; they stay open
}

/**
 * Expires past-due orders, then fills every open order whose card is at or
 * under its price. Each order is tried at most once per call. A limit order
 * whose start fails stays open, unchanged, for the next sweep.
 */
export async function fillOrders(sql: Sql, now = new Date(), deps: FillDeps = {}): Promise<FillResult> {
  const getMarket = deps.market ?? (() => market());
  const start = deps.start ?? startMachine;
  const holderOf = deps.holder ?? ((w: string) => isHolder(w).catch(() => false));
  const post = deps.post ?? fetch;
  const out: FillResult = { expired: 0, filled: 0, alerts: 0, failed: 0 };

  const expired = await sql`UPDATE orders SET status = 'expired' WHERE status = 'open' AND expires_at <= ${now} RETURNING id`;
  out.expired = expired.length;

  const open = await sql<OrderRow[]>`SELECT * FROM orders WHERE status = 'open' AND expires_at > ${now} ORDER BY created_at`;
  if (open.length === 0) return out;
  const cards = new Map((await getMarket()).cards.map((c) => [c.key, c]));

  for (const o of open) {
    const card = cards.get(o.gpu_key);
    if (!card) continue;
    const price = (await holderOf(o.wallet)) ? card.holderMicroPerHour : card.priceMicroPerHour;
    if (price > o.max_micro_per_hour) continue;

    if (o.kind === "alert") {
      const [row] = await sql<OrderRow[]>`
        UPDATE orders SET status = 'filled', filled_at = ${now} WHERE id = ${o.id} AND status = 'open' RETURNING *`;
      if (!row) continue;
      out.alerts++;
      if (row.webhook) await sendWebhook(post, row, card, price, now);
      continue;
    }

    // Limit order: hold the order row while the machine starts, so two
    // sweeps can never start two machines for one order.
    const filled = await sql.begin(async (tx) => {
      const [locked] = await tx<OrderRow[]>`SELECT * FROM orders WHERE id = ${o.id} AND status = 'open' FOR UPDATE SKIP LOCKED`;
      if (!locked) return false;
      let machineId: string;
      try {
        machineId = (await start(sql, o.wallet, { card: o.gpu_key, setup: o.setup as SetupId, capMinutes: o.cap_seconds != null ? o.cap_seconds / 60 : null })).id;
      } catch (e) {
        if (!(e instanceof UserError)) console.error("fillOrders", o.id, e);
        return null;
      }
      await tx`UPDATE orders SET status = 'filled', filled_at = ${now}, machine_id = ${machineId} WHERE id = ${o.id}`;
      return true;
    });
    if (filled === true) out.filled++;
    else if (filled === null) out.failed++;
  }
  return out;
}

async function sendWebhook(post: typeof fetch, o: OrderRow, card: Card, price: bigint, now: Date): Promise<void> {
  try {
    await post(o.webhook!, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "warp-alerts/1" },
      body: JSON.stringify({
        type: "price_alert", orderId: o.id, card: card.key, name: card.name,
        usdPerHour: Number(price) / 1e6, yourMaxUsdPerHour: Number(o.max_micro_per_hour) / 1e6,
        available: card.available, at: now.toISOString(),
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
  } catch {
    // Webhook failures are ignored: the alert is already marked filled.
  }
}
