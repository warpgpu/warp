"use client";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useAccount } from "./useAccount";
import { formatMicro } from "@/lib/client/format";
import { useT } from "./i18n";

/** Connect -> sign -> shows the balance. One button, three states. */
export function WalletButton({ big = false }: { big?: boolean }) {
  const { publicKey, connecting } = useWallet();
  const { setVisible } = useWalletModal();
  const { account, signIn, signingIn } = useAccount();
  const t = useT();
  const cls = `btn ${big ? "btn-p" : "btn-s"} wallet-btn`;
  if (account) {
    return (
      <Link href="/account" className={cls} title={account.wallet}>
        <span className="num">{formatMicro(account.balanceMicro)}</span>
        <span className="muted">{account.wallet.slice(0, 4)}…{account.wallet.slice(-4)}</span>
      </Link>
    );
  }
  if (publicKey) {
    return (
      <button className={cls} onClick={() => void signIn()} disabled={signingIn}>
        {signingIn ? t("wallet.signing") : t("wallet.signIn")}
      </button>
    );
  }
  return (
    <button className={cls} onClick={() => setVisible(true)} disabled={connecting}>
      {connecting ? t("wallet.connecting") : t("wallet.connect")}
    </button>
  );
}
