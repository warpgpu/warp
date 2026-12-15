// The life of a machine: start -> (provider found, setup loading) -> running
// -> stopped. Billing starts at "running" and ends at "stopped". A machine that
// never reaches "running" costs nothing.
import { randomBytes } from "node:crypto";
import type { Sql, Tx } from "@/lib/db";
import { tryLock, unlock } from "@/lib/db";
import { config } from "@/lib/config";
import { balanceOf, credit } from "@/lib/billing/ledger";
import { bill, due, stopBilling, type MachineRow } from "@/lib/billing/meter";
import { secondsFor } from "@/lib/money";
import { cardByKey } from "@/lib/market/gpus";
import { setupById, validImage, validSshKey, type SetupId } from "@/lib/setups";
import { isHolder } from "@/lib/holders";
import * as chain from "@/lib/akash/chain";

export const OFFER_LIMIT_MS = 3 * 60_000; // no provider offer in 3 minutes: cancel, no charge
export const START_LIMIT_MS = 12 * 60_000; // not answering in 12 minutes: cancel, no charge
export const DRY_READY_MS = 6_000;
/**
 * The sweep runs every minute (ops/docker-compose.yml). A machine must never
 * run past its credit or its limits until the next sweep, because that time
 * is paid to the provider and never billed. So a start needs credit for this
 * long for every live machine of the wallet, and the sweep stops a machine
 * now when its credit or a limit would end before the next sweep.
 */
export const SWEEP_HORIZON_S = 120;
const CEILING = 1.2; // the most over the list price we pay a provider
const MIN_MARGIN = 1.05; // and never more than the renter's price / 1.05
const MAX_DEPOSIT_USD = 50;

export const STOP_NOTES = {
  user: "Stopped by you.",
  credit: "Stopped because your credit ran out.",
  time: "Stopped at the time limit you set.",
  spend: "Stopped at the spending limit you set.",
  gone: "The provider ended this machine.",
} as const;

export class UserError extends Error {}

export interface StartInput {
  card: string; // "a100/80Gi"
  setup: SetupId;
  capMinutes?: number | null;
  capUsd?: number | null;
  image?: string;
  port?: number;
  sshKey?: string;
}

/** Live rentals are on for everyone in live mode, and for listed wallets in dry mode (the money test). */
export function rentsLive(wallet: string): boolean {
  if (config.mode === "live") return true;
  if (config.mode !== "dry") return false;
  return (process.env.LIVE_WALLETS ?? "").split(",").map((s) => s.trim()).includes(wallet);
}

export async function startMachine(sql: Sql, wallet: string, input: StartInput): Promise<{ id: string; dry: boolean }> {
  if (config.mode === "off") throw new UserError("Rentals are paused right now.");
  const setup = setupById(input.setup);
  if (!setup) throw new UserError("Pick a setup.");
  if (input.setup === "custom" && (!input.image || !validImage(input.image) || !input.port || input.port < 1 || input.port > 65535))
    throw new UserError("Give a public image name and the port it serves.");
  if (input.setup === "ssh" && (!input.sshKey || !validSshKey(input.sshKey))) throw new UserError("Paste a public SSH key (ssh-ed25519 or ssh-rsa).");
  const card = await cardByKey(input.card);
  if (!card) throw new UserError("That card isn't on the market right now.");
  const live = rentsLive(wallet);
  if (live && card.available < 1) throw new UserError(`No ${card.name} is free right now. Try another card or set a limit order.`);

  const holder = await isHolder(wallet).catch(() => false);
  const price = holder ? card.holderMicroPerHour : card.priceMicroPerHour;
  if (input.capMinutes != null && !(Number.isFinite(input.capMinutes) && input.capMinutes >= 1 && input.capMinutes <= 7 * 24 * 60))
    throw new UserError("A time limit is between 1 minute and 7 days.");
  if (input.capUsd != null && !(Number.isFinite(input.capUsd) && input.capUsd > 0 && input.capUsd <= 10_000))
    throw new UserError("A spending limit must be more than $0.");
  const capSeconds = input.capMinutes ? Math.round(input.capMinutes * 60) : null;
  const capMicro = input.capUsd ? BigInt(Math.round(input.capUsd * 1e6)) : null;
  const id = `m_${randomBytes(6).toString("hex")}`;
  const secret = randomBytes(12).toString("hex");
  // What we pay the provider stays under what the renter pays, holder or not.
  const maxUsdPerHour = Math.min((Number(card.listMicroPerHour) / 1e6) * CEILING, Number(price) / 1e6 / MIN_MARGIN);

  // Test credit leaves before a real rental, in its own transaction so a refused start keeps it out.
  if (live) await sql.begin(async (tx) => {
    await tx`SELECT 1 FROM accounts WHERE wallet = ${wallet} FOR UPDATE`;
    await voidTestCredit(tx, wallet);
  });
  // One start at a time per wallet: the account row lock makes the limit and credit checks hold under parallel starts.
  const balance = await sql.begin(async (tx) => {
    await tx`SELECT 1 FROM accounts WHERE wallet = ${wallet} FOR UPDATE`;
    const bal = await balanceOf(tx, wallet);
    const [{ n, burn }] = await tx<{ n: number; burn: bigint }[]>`
      SELECT count(*)::int AS n, coalesce(sum(micro_per_hour), 0)::bigint AS burn FROM machines WHERE wallet = ${wallet} AND status IN ('starting','running')`;
    if (secondsFor(bal, burn + price) < SWEEP_HORIZON_S)
      throw new UserError(`Add credit first: ${SWEEP_HORIZON_S / 60} minutes on a ${card.name}${n ? ", next to your other machines," : ""} needs about $${((Number(burn + price) / 3.6e9) * SWEEP_HORIZON_S).toFixed(4)}.`);
    if (n >= config.maxLivePerWallet) throw new UserError(`You can run ${config.maxLivePerWallet} machines at once. Stop one first.`);
    // A double click (or a retried request) must not rent the same machine twice.
    const [dup] = await tx`SELECT id FROM machines WHERE wallet = ${wallet} AND gpu_model = ${card.model} AND setup = ${input.setup}
      AND status = 'starting' AND created_at > now() - interval '10 seconds' LIMIT 1`;
    if (dup) throw new UserError(`You just started this machine. Open it from Machines (${dup.id}).`);
    await tx`
      INSERT INTO machines (id, wallet, gpu_model, gpu_ram, setup, status, dry, micro_per_hour, list_micro_per_hour, cap_seconds, cap_micro, akash)
      VALUES (${id}, ${wallet}, ${card.model}, ${card.ram}, ${input.setup}, 'starting', ${!live}, ${price.toString()}, ${card.listMicroPerHour.toString()},
        ${capSeconds}, ${capMicro?.toString() ?? null},
        ${tx.json({ spec: { setup: input.setup, model: card.model, ram: card.ram, image: input.image, port: input.port, sshKey: input.sshKey, secret, maxUsdPerHour } })})`;
    return bal;
  }) as bigint;

  if (live) {
    try {
      const have = await chain.actBalance();
      const deposit = Math.min(MAX_DEPOSIT_USD, Math.max(5, Number(balance) / 1e6), have - 0.5);
      if (deposit < 5) throw new UserError("We're at capacity right now. You weren't charged. Try again in a little while.");
      const spec = await specOf(sql, id);
      const state = await withAkashLock(sql, () =>
        chain.place(spec, deposit, async (pre) => {
          await sql`UPDATE machines SET akash = akash || ${sql.json({ chain: pre })} WHERE id = ${id}`;
        }),
      );
      await sql`UPDATE machines SET akash = akash || ${sql.json({ chain: state })}, note = 'Order placed. Waiting for a provider.' WHERE id = ${id}`;
    } catch (e) {
      await sql`UPDATE machines SET status = 'failed', stopped_at = now(), note = ${e instanceof UserError ? e.message : "We couldn't place the order. You weren't charged."} WHERE id = ${id}`;
      throw e instanceof UserError ? e : new UserError("We couldn't place the order. You weren't charged.");
    }
  }
  return { id, dry: !live };
}

async function specOf(sql: Sql, id: string): Promise<chain.Spec> {
  const [m] = await sql<{ akash: { spec: chain.Spec } }[]>`SELECT akash FROM machines WHERE id = ${id}`;
  return m.akash.spec;
}

/** Akash takes one transaction at a time from one wallet. */
async function withAkashLock<T>(sql: Sql, run: () => Promise<T>): Promise<T> {
  for (let i = 0; i < 20; i++) {
    if (await tryLock(sql, "akash-tx", 45)) {
      try {
        return await run();
      } finally {
        await unlock(sql, "akash-tx");
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("Akash is busy. Try again.");
}

interface StartingRow {
  id: string;
  wallet: string;
  status: string;
  dry: boolean;
  created_at: Date;
  akash: { spec: chain.Spec; chain?: chain.ChainState } | null;
}

/** Moves one starting machine forward. Several callers may race; a row claim keeps it to one. */
export async function advance(sql: Sql, id: string, now = new Date()): Promise<void> {
  const claimed = await sql<StartingRow[]>`
    UPDATE machines SET lock_until = ${new Date(now.getTime() + 50_000)}
    WHERE id = ${id} AND status = 'starting' AND (lock_until IS NULL OR lock_until < ${now})
    RETURNING id, wallet, status, dry, created_at, akash`;
  const m = claimed[0];
  if (!m) return;
  try {
    if (m.dry) {
      if (now.getTime() - m.created_at.getTime() >= DRY_READY_MS) await markRunning(sql, m.id, now, `${config.siteUrl}/dry/${m.id}`, "Dry run: a billing clock with no real GPU behind it.");
      return;
    }
    const state = m.akash?.chain;
    const fail = async (note: string) => {
      await sql`UPDATE machines SET status = 'failed', stopped_at = ${now}, note = ${note} WHERE id = ${m.id} AND status = 'starting'`;
      await closeOnChain(sql, m.id);
    };
    if (!state) return void (await fail("We couldn't place the order. You weren't charged."));
    const age = now.getTime() - state.placedAt;
    if (state.stage === "placed" && age > OFFER_LIMIT_MS) return void (await fail("No provider offered this GPU within 3 minutes, so we cancelled it. You weren't charged."));
    if (age > START_LIMIT_MS) return void (await fail("The machine didn't answer in time, so we cancelled it. You weren't charged."));
    try {
      const r = state.stage === "placed" ? await withAkashLock(sql, () => chain.step(m.akash!.spec, state)) : await chain.step(m.akash!.spec, state);
      await sql`UPDATE machines SET akash = akash || ${sql.json({ chain: r.state })}, note = ${r.ready ? null : r.waiting} WHERE id = ${m.id}`;
      if (r.ready) {
        const ok = await markRunning(sql, m.id, now, r.url, r.access);
        if (!ok) await closeOnChain(sql, m.id); // stopped while it was loading
      }
    } catch (e) {
      if (e instanceof chain.ProviderRefused) await fail("The provider couldn't run this setup, so we cancelled it. You weren't charged.");
      else console.error("advance", m.id, e);
    }
  } finally {
    await sql`UPDATE machines SET lock_until = NULL WHERE id = ${id}`;
  }
}

async function markRunning(sql: Sql, id: string, now: Date, url: string, access: string): Promise<boolean> {
  const rows = await sql`
    UPDATE machines SET status = 'running', ready_at = ${now}, url = ${url}, access = ${access}, note = NULL,
      share_code = ${randomBytes(5).toString("hex")}
    WHERE id = ${id} AND status = 'starting' RETURNING id`;
  return rows.length === 1;
}

/** Closes the Akash deployment behind a machine, once. Returns false when it must be retried. */
export async function closeOnChain(sql: Sql, id: string): Promise<boolean> {
  const [m] = await sql<{ akash: { chain?: chain.ChainState } | null; akash_closed: boolean; dry: boolean }[]>`SELECT akash, akash_closed, dry FROM machines WHERE id = ${id}`;
  if (!m || m.dry || m.akash_closed || !m.akash?.chain?.dseq) return true;
  try {
    await withAkashLock(sql, () => chain.close(m.akash!.chain!.dseq));
    await sql`UPDATE machines SET akash_closed = true WHERE id = ${id}`;
    return true;
  } catch (e) {
    console.error("close", id, e);
    return false;
  }
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Stops a machine at `at` (ms). One timer per machine; the sweep is the fallback if the process restarts. */
export function scheduleStop(sql: Sql, id: string, at: number, why: keyof typeof STOP_NOTES) {
  if (timers.has(id)) return;
  const t = setTimeout(() => {
    timers.delete(id);
    void (async () => {
      const r = await bill(sql, id, new Date(at));
      // Credit can change (a top-up) before the timer fires: only stop for credit if it really ran out.
      if (why === "credit" && !r?.stopReason) {
        const [o] = await sql<{ wallet: string }[]>`SELECT wallet FROM machines WHERE id = ${id}`;
        if (!o || (await balanceOf(sql, o.wallet)) > 0n) return;
      }
      await stopMachine(sql, id, STOP_NOTES[r?.stopReason ?? why], undefined, new Date(Math.min(Date.now(), at)));
    })().catch((e) => console.error("scheduled stop", id, e));
  }, Math.max(0, at - Date.now()));
  t.unref?.();
  timers.set(id, t);
}

/** Stops a machine: final bill, mark stopped, close on Akash. */
export async function stopMachine(sql: Sql, id: string, note: string, wallet?: string, now = new Date()) {
  const r = await stopBilling(sql, id, note, now, wallet);
  if (!r) return null;
  await closeOnChain(sql, id);
  return r;
}

/**
 * The sweep: run every few minutes by cron, and on page loads. Moves starting
 * machines forward, bills running ones to the second, stops the ones that hit
 * a limit or ran out of credit, and retries Akash closes that failed.
 */
export async function sweep(sql: Sql, now = new Date()) {
  if (!(await tryLock(sql, "sweep", 240))) return { skipped: true as const };
  try {
    const out = { advanced: 0, billed: 0, stopped: 0, closed: 0, chargedMicro: 0n };
    const starting = await sql<{ id: string }[]>`SELECT id FROM machines WHERE status = 'starting'`;
    for (const s of starting) {
      await advance(sql, s.id, now);
      out.advanced++;
    }
    const running = await sql<MachineRow[]>`SELECT id FROM machines WHERE status = 'running'`;
    for (const m of running) {
      const r = await bill(sql, m.id, now);
      if (!r) continue;
      out.billed++;
      out.chargedMicro += r.charged;
      if (r.stopReason) {
        if (await stopMachine(sql, m.id, STOP_NOTES[r.stopReason], undefined, now)) out.stopped++;
      }
    }
    // A limit or the credit that ends before the next sweep gets a timer for that exact second,
    // so a renter gets the full time they set and the provider is never paid for unbilled time.
    const live = await sql<MachineRow[]>`
      SELECT id, wallet, status, micro_per_hour, ready_at, stopped_at, cap_seconds, cap_micro, spent_micro FROM machines WHERE status = 'running' ORDER BY wallet`;
    const byWallet = new Map<string, MachineRow[]>();
    for (const m of live) byWallet.set(m.wallet, [...(byWallet.get(m.wallet) ?? []), m]);
    for (const [w, ms] of byWallet) {
      const rate = ms.reduce((a, m) => a + m.micro_per_hour, 0n);
      const bal = await balanceOf(sql, w);
      const creditEnds = rate > 0n ? now.getTime() + Number((bal * 3_600_000n) / rate) : Infinity;
      for (const m of ms) {
        const ends: { at: number; why: "credit" | "time" | "spend" }[] = [{ at: creditEnds, why: "credit" }];
        if (m.ready_at && m.cap_seconds != null) ends.push({ at: m.ready_at.getTime() + m.cap_seconds * 1000, why: "time" });
        if (m.ready_at && m.cap_micro != null) ends.push({ at: m.ready_at.getTime() + Number((m.cap_micro * 3_600_000n) / m.micro_per_hour), why: "spend" });
        const first = ends.sort((a, b) => a.at - b.at)[0];
        if (first.at <= now.getTime() + SWEEP_HORIZON_S * 1000) scheduleStop(sql, m.id, first.at, first.why);
      }
    }
    // Akash closes a deployment by itself when its deposit runs out.
    const liveRunning = await sql<{ id: string; dseq: string }[]>`
      SELECT id, akash->'chain'->>'dseq' AS dseq FROM machines WHERE status = 'running' AND NOT dry AND akash->'chain'->>'dseq' IS NOT NULL`;
    for (const m of liveRunning) {
      const open = await chain.isOpen(m.dseq).catch(() => true);
      if (!open) {
        await stopBilling(sql, m.id, STOP_NOTES.gone, now);
        await sql`UPDATE machines SET akash_closed = true WHERE id = ${m.id}`;
        out.stopped++;
      }
    }
    const unclosed = await sql<{ id: string }[]>`
      SELECT id FROM machines WHERE status IN ('stopped','failed') AND NOT dry AND NOT akash_closed AND akash->'chain'->>'dseq' IS NOT NULL`;
    for (const u of unclosed) if (await closeOnChain(sql, u.id)) out.closed++;
    // Dynamic imports: lib/orders imports this file.
    await (await import("@/lib/history")).recordPrices(sql, now).catch((e) => console.error("recordPrices", e));
    await (await import("@/lib/orders")).fillOrders(sql, now).catch((e) => console.error("fillOrders", e));
    // Top-ups whose page was closed before the payment landed still get credited.
    if (config.treasury) {
      const { checkTopup } = await import("@/lib/pay/topup");
      const open = await sql<{ id: string }[]>`
        SELECT id FROM topups WHERE status IN ('open', 'expired') AND created_at > ${new Date(now.getTime() - 6 * 3600_000)}
        ORDER BY created_at DESC LIMIT 20`;
      for (const t of open) await checkTopup(sql, t.id).catch((e) => console.error("checkTopup", t.id, e));
    }
    return out;
  } finally {
    await unlock(sql, "sweep");
  }
}

/**
 * Test credit is not real money. Before a wallet rents a real machine, the
 * part of its test credit not yet used on dry machines leaves the balance.
 * Real credit added on top stays. Caller holds the account row lock.
 */
export async function voidTestCredit(tx: Tx, wallet: string): Promise<void> {
  const [a] = await tx<{ test_credit: boolean; balance_micro: bigint }[]>`SELECT test_credit, balance_micro FROM accounts WHERE wallet = ${wallet}`;
  if (!a?.test_credit) return;
  const [{ granted }] = await tx<{ granted: bigint }[]>`
    SELECT coalesce(sum(delta_micro), 0)::bigint AS granted FROM ledger WHERE wallet = ${wallet} AND ref = ${`grant:dry:${wallet}`}`;
  const [{ used }] = await tx<{ used: bigint }[]>`SELECT coalesce(sum(spent_micro), 0)::bigint AS used FROM machines WHERE wallet = ${wallet} AND dry`;
  let left = granted - used;
  if (left > a.balance_micro) left = a.balance_micro;
  if (left > 0n) {
    await tx`INSERT INTO ledger (wallet, delta_micro, kind, ref, note)
      VALUES (${wallet}, ${(-left).toString()}, 'adjust', ${`grant:void:${wallet}`}, 'Test credit ends: it is not real money') ON CONFLICT (ref) DO NOTHING`;
    await tx`UPDATE accounts SET balance_micro = balance_micro - ${left.toString()} WHERE wallet = ${wallet}`;
  }
  await tx`UPDATE accounts SET test_credit = false WHERE wallet = ${wallet}`;
}

/** Dry mode: every new wallet gets test credit once, so the flow can be tried with no money. */
export async function grantDryCredit(sql: Sql, wallet: string): Promise<boolean> {
  if (config.mode !== "dry" || config.dryGrantUsd <= 0) return false;
  return sql.begin(async (tx) => {
    const ok = await credit(tx, wallet, BigInt(Math.round(config.dryGrantUsd * 1e6)), "grant", `grant:dry:${wallet}`, "Test credit for the dry run");
    if (ok) await tx`UPDATE accounts SET test_credit = true WHERE wallet = ${wallet}`;
    return ok;
  }) as Promise<boolean>;
}
