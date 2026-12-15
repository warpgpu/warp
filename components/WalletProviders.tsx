"use client";
import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import "@solana/wallet-adapter-react-ui/styles.css";

// Backpack and other Wallet Standard wallets appear on their own.
export function WalletProviders({ children }: { children: ReactNode }) {
  // Our own relay by default (public RPCs refuse browsers); NEXT_PUBLIC_SOLANA_RPC overrides it.
  const endpoint = useMemo(() => process.env.NEXT_PUBLIC_SOLANA_RPC || (typeof window !== "undefined" ? `${window.location.origin}/api/rpc` : "http://localhost:3210/api/rpc"), []);
  const wallets = useMemo(() => [new PhantomWalletAdapter(), new SolflareWalletAdapter()], []);
  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
