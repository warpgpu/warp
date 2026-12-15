import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { solCreditMicro, verifyTopup, USDC_MINT, type TxLike } from "@/lib/pay/verify";
import { parsePythPriceUpdate } from "@/lib/pay/solprice";
import { checkTopup, createTopup } from "@/lib/pay/topup";
import { config } from "@/lib/config";
import { balanceOf } from "@/lib/billing/ledger";
import type { Sql } from "@/lib/db";
import { testDb } from "./helpers";

const pk = () => Keypair.generate().publicKey.toBase58();
const payer = pk();
const treasury = pk();

function solTx(opts: { reference: string; lamports: number; from?: string; to?: string; err?: unknown; payerSigns?: boolean }): TxLike {
  const from = opts.from ?? payer;
  const to = opts.to ?? treasury;
  return {
    blockTime: 1_797_330_000,
    meta: { err: opts.err ?? null, preBalances: [5e9, 1e9, 1, 0], postBalances: [5e9 - opts.lamports - 5000, 1e9 + opts.lamports, 1, 0] },
    transaction: {
      message: {
        accountKeys: [
          { pubkey: from, signer: opts.payerSigns ?? true },
          { pubkey: to, signer: false },
          { pubkey: "11111111111111111111111111111111", signer: false },
          { pubkey: opts.reference, signer: false },
        ],
      },
    },
  };
}

function usdcTx(opts: { reference: string; atoms: number; mint?: string; owner?: string }): TxLike {
  const bal = (amount: number) => ({ accountIndex: 1, mint: opts.mint ?? USDC_MINT, owner: opts.owner ?? treasury, uiTokenAmount: { amount: String(amount) } });
  return {
    blockTime: 1_797_330_000,
    meta: { err: null, preBalances: [1, 1, 1], postBalances: [1, 1, 1], preTokenBalances: [bal(10_000_000)], postTokenBalances: [bal(10_000_000 + opts.atoms)] },
    transaction: { message: { accountKeys: [{ pubkey: payer, signer: true }, { pubkey: pk(), signer: false }, { pubkey: opts.reference, signer: false }] } },
  };
}

describe("verifyTopup", () => {
  const reference = pk();
  const base = { reference, treasury, payer };

  it("accepts a SOL payment of at least the amount", () => {
    expect(verifyTopup(solTx({ reference, lamports: 20_000_000 }), { ...base, token: "SOL", minAtoms: 20_000_000n })).toEqual({ ok: true, atoms: 20_000_000n });
  });
  it("refuses a short, failed, unrelated or redirected SOL payment", () => {
    const e = { ...base, token: "SOL" as const, minAtoms: 20_000_000n };
    expect(verifyTopup(solTx({ reference, lamports: 19_999_999 }), e).ok).toBe(false);
    expect(verifyTopup(solTx({ reference, lamports: 20_000_000, err: { InstructionError: [0, "x"] } }), e).ok).toBe(false);
    expect(verifyTopup(solTx({ reference: pk(), lamports: 20_000_000 }), e).ok).toBe(false);
    expect(verifyTopup(solTx({ reference, lamports: 20_000_000, to: pk() }), e).ok).toBe(false);
    expect(verifyTopup(solTx({ reference, lamports: 20_000_000, from: pk() }), e).ok).toBe(false);
    expect(verifyTopup(solTx({ reference, lamports: 20_000_000, payerSigns: false }), e).ok).toBe(false);
  });
  it("accepts USDC only for the right mint and owner", () => {
    const e = { ...base, token: "USDC" as const, minAtoms: 5_000_000n };
    expect(verifyTopup(usdcTx({ reference, atoms: 5_000_000 }), e)).toEqual({ ok: true, atoms: 5_000_000n });
    expect(verifyTopup(usdcTx({ reference, atoms: 5_000_000, mint: pk() }), e).ok).toBe(false);
    expect(verifyTopup(usdcTx({ reference, atoms: 5_000_000, owner: pk() }), e).ok).toBe(false);
    expect(verifyTopup(usdcTx({ reference, atoms: 4_999_999 }), e).ok).toBe(false);
  });
  it("values SOL in micro-dollars", () => {
    expect(solCreditMicro(1_000_000_000n, 55.63)).toBe(55_630_000n);
    expect(solCreditMicro(20_000_000n, 55.5)).toBe(1_110_000n);
  });
  it("reads a Pyth price account", () => {
    const b = new Uint8Array(134);
    const v = new DataView(b.buffer);
    b[40] = 1; // Full verification
    b.set(Buffer.from("ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", "hex"), 41);
    v.setBigInt64(73, 5_563_341_541n, true);
    v.setInt32(89, -8, true);
    v.setBigInt64(93, 1_797_331_805n, true);
    expect(parsePythPriceUpdate(b)).toEqual({ price: 55.63341541, publishTime: 1_797_331_805 });
    b[41] = 0;
    expect(parsePythPriceUpdate(b)).toBeNull();
  });
});

describe("checkTopup credits once", () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = await testDb();
    config.treasury = treasury;
  });
  afterAll(async () => sql.end());

  it("credits a USDC top-up once, however often it is checked", async () => {
    await sql`INSERT INTO accounts (wallet) VALUES (${payer}) ON CONFLICT DO NOTHING`;
    const order = await createTopup(sql, payer, "USDC", 5);
    const tx = usdcTx({ reference: order.reference, atoms: 5_000_000 });
    const findTxs = async () => [{ signature: "sigA", tx }];
    const results = await Promise.all([1, 2, 3, 4].map(() => checkTopup(sql, order.id, { findTxs })));
    expect(results.filter((r) => r.status === "credited" && !r.already).length).toBe(1);
    expect(await balanceOf(sql, payer)).toBe(5_000_000n);
    const again = await checkTopup(sql, order.id, { findTxs });
    expect(again).toMatchObject({ status: "credited", already: true });
    expect(await balanceOf(sql, payer)).toBe(5_000_000n);
  });

  it("will not credit one transaction to two orders", async () => {
    const a = await createTopup(sql, payer, "USDC", 2);
    const b = await createTopup(sql, payer, "USDC", 2);
    // A transaction that carries both references.
    const tx = usdcTx({ reference: a.reference, atoms: 2_000_000 });
    tx.transaction.message.accountKeys.push({ pubkey: b.reference, signer: false });
    const findTxs = async () => [{ signature: "sigShared", tx }];
    expect((await checkTopup(sql, a.id, { findTxs })).status).toBe("credited");
    expect((await checkTopup(sql, b.id, { findTxs })).status).toBe("waiting");
    expect(await balanceOf(sql, payer)).toBe(7_000_000n);
  });

  it("values a SOL top-up at the block price", async () => {
    const order = await createTopup(sql, payer, "SOL", 1, 50);
    expect(order.amountAtoms).toBe(20_000_000n);
    const tx = solTx({ reference: order.reference, lamports: 20_000_000 });
    const r = await checkTopup(sql, order.id, { findTxs: async () => [{ signature: "sigSol", tx }], priceAt: async () => ({ price: 55.5, source: "test" }) });
    expect(r).toMatchObject({ status: "credited", creditMicro: 1_110_000n });
  });

  it("waits while nothing has landed and refuses out-of-range amounts", async () => {
    const order = await createTopup(sql, payer, "USDC", 3);
    expect((await checkTopup(sql, order.id, { findTxs: async () => [] })).status).toBe("waiting");
    await expect(createTopup(sql, payer, "USDC", 0.5)).rejects.toThrow(/between/);
  });
});
