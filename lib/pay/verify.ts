// Checks that a confirmed Solana transaction is the top-up we asked for.
// Pure: it reads a parsed transaction and returns what was paid, or why not.
//
// We read balance changes, not instructions, so a payment counts the same
// whether it came from a plain transfer or from inside another program.

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export interface Expect {
  token: "SOL" | "USDC";
  reference: string; // base58 public key that must be in the transaction
  treasury: string; // base58 wallet that must receive the money
  payer: string; // the signed-in wallet; must sign the transaction
  minAtoms: bigint; // lamports or USDC base units
  usdcMint?: string;
}

/** The parts of a parsed transaction we read. Matches @solana/web3.js ParsedTransactionWithMeta. */
export interface TxLike {
  meta: {
    err: unknown;
    preBalances: number[];
    postBalances: number[];
    preTokenBalances?: TokenBal[] | null;
    postTokenBalances?: TokenBal[] | null;
  } | null;
  transaction: { message: { accountKeys: { pubkey: { toBase58(): string } | string; signer: boolean }[] } };
  blockTime?: number | null;
}
interface TokenBal {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string };
}

export type Verdict = { ok: true; atoms: bigint } | { ok: false; reason: string };

const key = (k: { pubkey: { toBase58(): string } | string }) => (typeof k.pubkey === "string" ? k.pubkey : k.pubkey.toBase58());

export function verifyTopup(tx: TxLike, e: Expect): Verdict {
  if (!tx.meta) return { ok: false, reason: "The transaction has no result yet." };
  if (tx.meta.err) return { ok: false, reason: "The transaction failed on chain." };
  const keys = tx.transaction.message.accountKeys;
  const names = keys.map(key);
  if (!names.includes(e.reference)) return { ok: false, reason: "The transaction is not for this top-up." };
  const payerIdx = names.indexOf(e.payer);
  if (payerIdx < 0 || !keys[payerIdx].signer) return { ok: false, reason: "The signed-in wallet did not sign this payment." };

  let received: bigint;
  if (e.token === "SOL") {
    const i = names.indexOf(e.treasury);
    if (i < 0) return { ok: false, reason: "The treasury did not receive this payment." };
    if (keys[i].signer) return { ok: false, reason: "The treasury must not sign a top-up." };
    received = BigInt(tx.meta.postBalances[i]) - BigInt(tx.meta.preBalances[i]);
  } else {
    const mint = e.usdcMint ?? USDC_MINT;
    const sum = (list: TokenBal[] | null | undefined) =>
      (list ?? []).filter((b) => b.mint === mint && b.owner === e.treasury).reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), 0n);
    received = sum(tx.meta.postTokenBalances) - sum(tx.meta.preTokenBalances);
  }
  if (received <= 0n) return { ok: false, reason: `The treasury did not receive ${e.token} in this transaction.` };
  if (received < e.minAtoms) return { ok: false, reason: `The payment was smaller than the top-up (${received} < ${e.minAtoms}).` };
  return { ok: true, atoms: received };
}

/** Credit for a SOL payment: lamports x price, in micro-dollars, rounded down. */
export function solCreditMicro(lamports: bigint, solUsd: number): bigint {
  // price in micro-dollars per SOL, then scale lamports (1e9 per SOL).
  const microPerSol = BigInt(Math.floor(solUsd * 1_000_000));
  return (lamports * microPerSol) / 1_000_000_000n;
}

/** Credit for a USDC payment: 1 USDC base unit is 1 micro-dollar. */
export const usdcCreditMicro = (atoms: bigint) => atoms;
