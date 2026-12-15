"use client";
// Builds the top-up transfer in the browser, simulates it against mainnet,
// and only then asks the wallet to sign. The reference key rides along as a
// read-only account so the server can find the payment.
import { Connection, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";

export interface TopupOrder {
  id: string;
  reference: string;
  token: "SOL" | "USDC";
  amountAtoms: string;
  treasury: string;
  usdcMint: string;
}

function withReference(ix: TransactionInstruction, reference: PublicKey) {
  ix.keys.push({ pubkey: reference, isSigner: false, isWritable: false });
  return ix;
}

export async function buildTopupTx(conn: Connection, payer: PublicKey, o: TopupOrder): Promise<Transaction> {
  const reference = new PublicKey(o.reference);
  const treasury = new PublicKey(o.treasury);
  const amount = BigInt(o.amountAtoms);
  let ix: TransactionInstruction;
  const tx = new Transaction();
  if (o.token === "SOL") {
    ix = SystemProgram.transfer({ fromPubkey: payer, toPubkey: treasury, lamports: amount });
  } else {
    const mint = new PublicKey(o.usdcMint);
    const from = getAssociatedTokenAddressSync(mint, payer);
    const to = getAssociatedTokenAddressSync(mint, treasury, true);
    // Makes the treasury's USDC account if it doesn't exist yet; does nothing when it does.
    if (!(await conn.getAccountInfo(to, "confirmed"))) tx.add(createAssociatedTokenAccountIdempotentInstruction(payer, to, treasury, mint));
    ix = createTransferCheckedInstruction(from, mint, to, payer, amount, 6);
  }
  tx.add(withReference(ix, reference));
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.lastValidBlockHeight = lastValidBlockHeight;
  tx.feePayer = payer;
  return tx;
}

/** Runs the transaction against the chain without sending it. Returns a plain reason when it would fail. */
export async function simulate(conn: Connection, tx: Transaction): Promise<string | null> {
  const r = await conn.simulateTransaction(tx);
  if (!r.value.err) return null;
  const logs = (r.value.logs ?? []).join(" ");
  if (/insufficient (lamports|funds)/i.test(logs) || JSON.stringify(r.value.err).includes("InsufficientFunds")) return "This wallet doesn't hold enough for this top-up plus the network fee.";
  if (/AccountNotFound|could not find account/i.test(logs + JSON.stringify(r.value.err))) return "This wallet has no USDC account, or the treasury has none yet.";
  return `The payment would fail on chain (${JSON.stringify(r.value.err)}). Nothing was sent.`;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `Request failed (${r.status}).`);
  return j as T;
}
