"use client";
// The signed-in account, shared by every page. Sign-in = connect a wallet,
// then sign the server's message once.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import bs58 from "bs58";
import { api } from "@/lib/client/pay";

export interface Account {
  wallet: string;
  mode: "off" | "dry" | "live";
  balanceMicro: string;
  testCredit: boolean;
  holder: boolean;
  spend: { allTimeMicro: string; monthMicro: string; byCard: { card: string; micro: string }[] };
  machines: MachineView[];
  topups: { id: string; token: string; amount_atoms: string; status: string; signature: string | null; credit_micro: string | null; created_at: string }[];
}
export interface MachineView {
  id: string; card: string; cardName: string; setup: string; setupName: string; status: string; dry: boolean;
  microPerHour: string; capSeconds: number | null; capMicro: string | null; spentMicro: string;
  createdAt: string; readyAt: string | null; stoppedAt: string | null; url: string | null; access: string | null;
  note: string | null; shareCode: string | null; akash: { dseq: string; provider: string | null } | null;
}

interface Ctx {
  account: Account | null;
  loading: boolean;
  signingIn: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}
const AccountCtx = createContext<Ctx | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const { publicKey, signMessage, disconnect } = useWallet();
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/account", { cache: "no-store" });
      setAccount(r.ok ? await r.json() : null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A different wallet in the extension means a different account.
  useEffect(() => {
    if (account && publicKey && publicKey.toBase58() !== account.wallet) setAccount(null);
  }, [publicKey, account]);

  const signIn = useCallback(async () => {
    if (!publicKey || !signMessage) {
      setError("This wallet can't sign messages. Try Phantom, Solflare or Backpack.");
      return;
    }
    setSigningIn(true);
    setError(null);
    try {
      const wallet = publicKey.toBase58();
      const { nonce, message } = await api<{ nonce: string; message: string }>("/api/auth/nonce", { method: "POST", body: JSON.stringify({ wallet }) });
      const sig = await signMessage(new TextEncoder().encode(message));
      await api("/api/auth/verify", { method: "POST", body: JSON.stringify({ wallet, nonce, signature: bs58.encode(sig) }) });
      await refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/reject|declin|cancel/i.test(msg) ? "You cancelled the signature. Nothing happened." : msg);
    } finally {
      setSigningIn(false);
    }
  }, [publicKey, signMessage, refresh]);

  const signOut = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setAccount(null);
    await disconnect().catch(() => {});
  }, [disconnect]);

  return <AccountCtx.Provider value={{ account, loading, signingIn, error, refresh, signIn, signOut }}>{children}</AccountCtx.Provider>;
}

export function useAccount() {
  const c = useContext(AccountCtx);
  if (!c) throw new Error("useAccount outside AccountProvider");
  return c;
}
