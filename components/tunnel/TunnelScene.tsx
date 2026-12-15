"use client";
// The full warp tunnel behind the home page. three.js loads after first paint;
// until then (or without WebGL) a CSS glow and streaks stand in.
import { useEffect, useRef, useState } from "react";
import { SETUPS } from "@/lib/setups";
import { useT } from "@/components/i18n";
import type { SceneHandle } from "./scene";

export function TunnelScene({ mode = "home" }: { mode?: "home" | "backdrop" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  const t = useT();
  const perHour = t("rent.perHour");
  const freeOf = t("home.market.signFree");

  useEffect(() => {
    let handle: SceneHandle | null = null;
    let dead = false;
    const idle = (cb: () => void) =>
      typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(cb, { timeout: 700 }) : setTimeout(cb, 300);
    const start = () =>
      idle(async () => {
        try {
          const probe = document.createElement("canvas");
          if (!(probe.getContext("webgl2") || probe.getContext("webgl"))) return;
          const [{ createScene }] = await Promise.all([import("./scene"), document.fonts?.ready]);
          if (dead || !ref.current) return;
          const font = getComputedStyle(document.body).fontFamily || "system-ui";
          handle = createScene(ref.current, {
            mode,
            setupNames: SETUPS.map((s) => s.name),
            perHour,
            freeOf: (a, b) => freeOf.replace("{free}", String(a)).replace("{total}", String(b)),
            font,
          });
          requestAnimationFrame(() => !dead && setOn(true));
        } catch (e) {
          console.warn("Tunnel scene is off:", e);
        }
      });
    // after first paint; don't wait on slow third-party loads past 2.5 s
    let started = false;
    const go = () => { if (!started) { started = true; start(); } };
    const fallback = setTimeout(go, 2500);
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
    return () => {
      dead = true;
      clearTimeout(fallback);
      window.removeEventListener("load", go);
      handle?.dispose();
    };
  }, [mode, perHour, freeOf]);

  return (
    <div className={`tunnel tunnel-${mode}${on ? " on" : ""}`} aria-hidden="true">
      <div className="tunnel-fallback" />
      <canvas ref={ref} className="tunnel-gl" />
      <style>{`
        .tunnel{position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden}
        .tunnel-gl{position:absolute;inset:0;width:100%;height:100%;display:block;opacity:0;transition:opacity 1.2s ease}
        .tunnel.on .tunnel-gl{opacity:1}
        .tunnel.on .tunnel-fallback{opacity:0}
        .tunnel-fallback{position:absolute;inset:0;transition:opacity 1.2s ease;
          --vx:68%;--vy:42%;
          background:
            radial-gradient(circle at var(--vx) var(--vy),rgba(255,170,110,.55) 0 1.5%,rgba(252,79,0,.28) 6%,transparent 22%),
            repeating-conic-gradient(from 0deg at var(--vx) var(--vy),rgba(252,79,0,.16) 0 .4deg,transparent .4deg 5deg,rgba(242,241,237,.09) 5deg 5.25deg,transparent 5.25deg 11deg);
          -webkit-mask:radial-gradient(circle at var(--vx) var(--vy),transparent 0 3%,#000 18%,#000 60%,transparent 95%);
                  mask:radial-gradient(circle at var(--vx) var(--vy),transparent 0 3%,#000 18%,#000 60%,transparent 95%)}
        .tunnel-backdrop .tunnel-fallback{opacity:.55}
        .tunnel-backdrop.on .tunnel-gl{opacity:.55}
        @media (max-width:760px){.tunnel-fallback{--vx:50%;--vy:62%}.tunnel-backdrop .tunnel-fallback{--vy:55%}}
        @media (prefers-reduced-motion:reduce){.tunnel-gl,.tunnel-fallback{transition:none}}
      `}</style>
    </div>
  );
}
