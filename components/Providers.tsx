"use client";
import type { ReactNode } from "react";
import { WalletProviders } from "./WalletProviders";
import { AccountProvider } from "./useAccount";
import { LangProvider } from "./i18n";
import type { Lang } from "@/lib/i18n";

export function Providers({ lang, children }: { lang: Lang; children: ReactNode }) {
  return (
    <LangProvider initial={lang}>
      <WalletProviders>
        <AccountProvider>{children}</AccountProvider>
      </WalletProviders>
    </LangProvider>
  );
}
