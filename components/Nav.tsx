"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { WalletButton } from "./WalletButton";
import { useT } from "./i18n";

export function Nav() {
  const path = usePathname();
  const t = useT();
  const links = [
    { href: "/market", label: t("nav.market") },
    { href: "/machines", label: t("nav.machines") },
    { href: "/agents", label: t("nav.agents") },
    { href: "/docs", label: t("nav.docs") },
    { href: "/coin", label: "$WARP" },
  ];
  return (
    <header className="nav">
      <Link href="/" className="logo" aria-label="Warp, home">
        <img src="/logo.svg" alt="" width={26} height={26} />
        <span>Warp</span>
      </Link>
      <nav aria-label="Main">
        <ul>
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} aria-current={path?.startsWith(l.href) ? "page" : undefined}>{l.label}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <WalletButton />
      <style>{`
        .nav{position:fixed;top:0;left:0;right:0;z-index:20;display:flex;align-items:center;gap:28px;padding:16px var(--pad-x);
          background:linear-gradient(180deg,rgba(12,12,12,.9),rgba(12,12,12,0))}
        .logo{font-weight:850;font-stretch:125%;font-size:24px;letter-spacing:-.02em;text-decoration:none;display:flex;align-items:center;gap:10px}
        .logo img{transition:transform .6s var(--ease-warp)} .logo:hover img{transform:rotate(45deg) scale(1.08)}
        .nav nav{margin-left:auto} .nav ul{display:flex;gap:26px;list-style:none;margin:0;padding:0}
        .nav ul a{text-decoration:none;color:var(--fog);font-size:15px;position:relative;padding:4px 0}
        .nav ul a::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(90deg,transparent,var(--orange),var(--bone));
          transform:scaleX(0);transform-origin:left;transition:transform var(--t-mid) var(--ease-warp)}
        .nav ul a:hover,.nav ul a[aria-current="page"]{color:var(--bone)}
        .nav ul a:hover::after,.nav ul a[aria-current="page"]::after{transform:scaleX(1)}
        @media (max-width:820px){.nav{gap:12px}.nav nav{display:none}}
      `}</style>
    </header>
  );
}
