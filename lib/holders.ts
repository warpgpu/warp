// $WARP holders pay a lower markup. Until the coin exists (WARP_MINT empty),
// nobody is a holder. Balances are read from Solana and kept for 5 minutes.
import { config } from "@/lib/config";

const seen = new Map<string, { at: number; holder: boolean }>();

export async function warpBalanceAtoms(wallet: string, fetcher: typeof fetch = fetch): Promise<bigint> {
  if (!config.warpMint) return 0n;
  const body = {
    jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner",
    params: [wallet, { mint: config.warpMint }, { encoding: "jsonParsed", commitment: "confirmed" }],
  };
  const r = await fetcher(config.solanaRpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  const j = (await r.json()) as { result?: { value: { account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }[] } };
  return (j.result?.value ?? []).reduce((s, a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n);
}

export async function isHolder(wallet: string): Promise<boolean> {
  if (!config.warpMint) return false;
  const c = seen.get(wallet);
  if (c && Date.now() - c.at < 300_000) return c.holder;
  const holder = (await warpBalanceAtoms(wallet)) >= config.holderMinAtoms;
  seen.set(wallet, { at: Date.now(), holder });
  return holder;
}
