"use client";
// Shared parts of the docs, agents and changelog pages: heading, table of
// contents that follows the scroll, sections that fly in, code with a copy button.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { TunnelBackdrop } from "@/components/tunnel";
import { useT } from "@/components/i18n";
import "./docs.css";

export function DocShell({ children }: { children: ReactNode }) {
  return (
    <>
      <TunnelBackdrop />
      <main className="page">{children}</main>
    </>
  );
}

export function DocHead({ kicker, title, sub }: { kicker: string; title: string; sub?: ReactNode }) {
  return (
    <header className="page-head">
      <span className="dc-kicker">{kicker}</span>
      <h1 className="warp-in">{title}</h1>
      {sub && <p className="dc-sub">{sub}</p>}
    </header>
  );
}

/** Adds dc-on to every .dc-fly element under the root when it reaches the screen. */
export function useFlyIn() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const els = Array.from(root.querySelectorAll<HTMLElement>(".dc-fly"));
    if (!("IntersectionObserver" in window)) {
      els.forEach((e) => e.classList.add("dc-on"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) {
          e.target.classList.add("dc-on");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.05 },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
  return ref;
}

/** The section id nearest the top of the screen. */
function useActive(ids: string[]) {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    const onScroll = () => {
      let cur = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < 140) cur = id;
      }
      setActive(cur);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [ids]);
  return active;
}

export function Toc({ items }: { items: { id: string; label: string }[] }) {
  const t = useT();
  const [ids] = useState(() => items.map((i) => i.id));
  const active = useActive(ids);
  return (
    <nav className="dc-toc" aria-label={t("docs.toc")}>
      <span className="label">{t("docs.toc")}</span>
      {items.map((i) => (
        <a key={i.id} href={`#${i.id}`} aria-current={active === i.id ? "true" : undefined}>
          {i.label}
        </a>
      ))}
    </nav>
  );
}

/** A code block with a copy button. Lines that start with # are shown as comments. */
export function Code({ code, lang = "sh", label }: { code: string; lang?: string; label?: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch {
      /* the code stays on screen to select by hand */
    }
  };
  return (
    <div className="dc-code">
      <div className="dc-code-head">
        <span className="dc-code-lang" style={label ? { textTransform: "none", letterSpacing: 0 } : undefined}>{label ?? lang}</span>
        <button type="button" className="dc-copy" onClick={copy} data-done={done} aria-label={done ? t("docs.copied") : t("docs.copyLabel")}>
          {done ? t("docs.copied") : t("docs.copy")}
        </button>
      </div>
      <pre tabIndex={0}>
        <code>
          {code.split("\n").map((line, i) => (
            <span key={i} className={/^\s*(#|\/\/)/.test(line) ? "dc-c" : undefined}>
              {line}
              {"\n"}
            </span>
          ))}
        </code>
      </pre>
      <span className="sr-only" role="status" aria-live="polite" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        {done ? t("docs.copied") : ""}
      </span>
    </div>
  );
}

export const C = ({ children }: { children: ReactNode }) => <code className="dc-inline">{children}</code>;
