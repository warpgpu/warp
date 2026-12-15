"use client";
import Link from "next/link";
import { LANGS, type Lang } from "@/lib/i18n";
import { useLang, useT } from "./i18n";

export function Footer({ github, x, treasury, warpMint }: { github: string; x: string; treasury: string; warpMint: string }) {
  const { lang, setLang } = useLang();
  const t = useT();
  return (
    <footer className="foot">
      <div className="foot-row">
        <Link href="/" className="foot-logo"><img src="/logo.svg" alt="" width={22} height={22} /> Warp</Link>
        <nav aria-label="Footer" className="foot-links">
          <Link href="/market">{t("nav.market")}</Link>
          <Link href="/machines">{t("nav.machines")}</Link>
          <Link href="/agents">{t("nav.agents")}</Link>
          <Link href="/docs">{t("nav.docs")}</Link>
          <Link href="/coin">$WARP</Link>
          <Link href="/live">{t("footer.live")}</Link>
          <Link href="/status">{t("footer.status")}</Link>
          <Link href="/changelog">{t("footer.changelog")}</Link>
          <a href={github} rel="noopener">{t("footer.source")}</a>
          <a href={x} rel="noopener">X</a>
        </nav>
        <label className="foot-lang">
          <span className="muted">{t("footer.language")}</span>
          <select className="select" value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
            {Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
      <p className="muted foot-small">
        {t("footer.supply")} Treasury: {treasury ? <a href={`https://solscan.io/account/${treasury}`} rel="noopener">{treasury}</a> : "to be set"}.
        {warpMint ? <> $WARP: <a href={`https://solscan.io/token/${warpMint}`} rel="noopener">{warpMint}</a>.</> : null}
      </p>
      <style>{`
        .foot{position:relative;z-index:2;border-top:1px solid var(--line);padding:32px var(--pad-x) 40px;background:rgba(12,12,12,.9)}
        .foot-row{display:flex;flex-wrap:wrap;gap:24px;align-items:center}
        .foot-logo{display:flex;gap:8px;align-items:center;font-weight:850;font-stretch:125%;text-decoration:none;font-size:20px}
        .foot-links{display:flex;flex-wrap:wrap;gap:18px;flex:1}
        .foot-links a{color:var(--fog);text-decoration:none;font-size:15px} .foot-links a:hover{color:var(--bone);text-decoration:underline}
        .foot-lang{display:flex;gap:10px;align-items:center;font-size:14px} .foot-lang .select{width:auto;padding:8px 10px}
        .foot-small{font-size:13px;margin-top:18px;word-break:break-all}
      `}</style>
    </footer>
  );
}
