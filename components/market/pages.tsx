"use client";
import { useT } from "@/components/i18n";
import { Backdrop, Head } from "./shared";
import { MarketBoard } from "./MarketBoard";

export function MarketPage() {
  const t = useT();
  return (
    <>
      <Backdrop />
      <main className="page">
        <Head kicker={t("market.kicker")} title={t("market.title")} sub={t("market.sub")} />
        <MarketBoard />
      </main>
    </>
  );
}
