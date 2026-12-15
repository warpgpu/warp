"use client";
// Home: one camera path down the warp tunnel. Each section is a scroll station
// (data-st) that the scene follows. Built from the tunnel design prototype.
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { SETUPS, type SetupId } from "@/lib/setups";
import { useT } from "@/components/i18n";
import { useAccount } from "@/components/useAccount";
import { RentBox, type RentBoxHandle, type RentBoxState } from "@/components/RentBox";
import { TunnelScene } from "@/components/tunnel/TunnelScene";
import { setTunnel } from "@/components/tunnel/store";
import { Roll } from "./Roll";
import { useGpus } from "./useGpus";
import { HOME_CSS } from "./homeCss";

/** Puts React nodes into a "{name}" template. */
function fill(tpl: string, parts: Record<string, ReactNode>): ReactNode {
  return tpl.split(/(\{\w+\})/).map((s, i) => {
    const m = /^\{(\w+)\}$/.exec(s);
    return <Fragment key={i}>{m && m[1] in parts ? parts[m[1]] : s}</Fragment>;
  });
}

const WATCH_PTS: [number, number][] = Array.from({ length: 45 }, (_, i) => [i * 10, Math.min(84, 34 + Math.sin(i * 0.55) * 10 + Math.sin(i * 1.7) * 5 + i * 1.15)]);

export function HomePage() {
  const t = useT();
  const { data, error } = useGpus();
  const [card, setCard] = useState<string>("a100/80Gi");
  const [setup, setSetup] = useState<SetupId>("jupyter");
  const [marketSeen, setMarketSeen] = useState(false);
  const rentRef = useRef<RentBoxHandle>(null);
  const rentBoxWrap = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const clockRing = useRef<HTMLDivElement>(null);
  const clockTxt = useRef<HTMLSpanElement>(null);
  const watchPath = useRef<SVGPathElement>(null);
  const watchDot = useRef<SVGCircleElement>(null);
  const watchTxt = useRef<HTMLSpanElement>(null);
  const closeRef = useRef<HTMLElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);

  // the 8 cards with the most GPUs carry the market table and the tunnel signs
  const top = useMemo(() => (data ? [...data.cards].sort((a, b) => b.total - a.total || b.available - a.available).slice(0, 8) : []), [data]);
  useEffect(() => {
    if (top.length) setTunnel({ market: top.map(({ key, name, model, usdPerHour, available, total }) => ({ key, name, model, usdPerHour, available, total })) });
  }, [top]);

  const onRentChange = useCallback((s: RentBoxState) => {
    setTunnel({
      card: s.card ? { key: s.card.key, name: s.card.name, model: s.card.model, usdPerHour: s.card.usdPerHour, available: s.card.available, total: s.card.total } : null,
      minutes: s.minutes,
      setup: Math.max(0, SETUPS.findIndex((x) => x.id === s.setup)),
    });
  }, []);
  const pickSetup = (id: SetupId) => {
    setSetup(id);
    setTunnel({ pulse: 1 });
  };
  const pickCard = (k: string) => {
    setCard(k);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    rentBoxWrap.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  };

  // scroll stations + the small DOM scenes tied to them
  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let queued = false;
    const measure = () => {
      queued = false;
      const secs = [...(mainRef.current?.querySelectorAll<HTMLElement>("[data-st]") ?? [])];
      if (!secs.length) return;
      const y = scrollY + innerHeight * 0.5;
      let i = 0;
      for (let k = 0; k < secs.length; k++) if (secs[k].offsetTop <= y) i = k;
      const s = secs[i];
      const secT = Math.min(1, Math.max(0, (y - s.offsetTop) / s.offsetHeight));
      setTunnel({ sec: i, secT });
      // start: the clock runs once the machine "answers"
      if (i === 3 || reduced || i > 3) {
        const p = reduced || i > 3 ? 1 : Math.min(1, Math.max(0, (secT - 0.35) / 0.45));
        clockRing.current?.style.setProperty("--p", String(p));
        if (clockTxt.current) clockTxt.current.textContent = p > 0 ? t("home.start.answered") : t("home.start.waiting");
      }
      // agents: the price line walks down to your price
      if (i === 6 || reduced || i > 6) {
        const p = reduced || i > 6 ? 1 : Math.min(1, Math.max(0, (secT - 0.2) / 0.55));
        const n = Math.max(2, Math.round(p * 44));
        const pts = WATCH_PTS.slice(0, n);
        watchPath.current?.setAttribute("d", "M" + pts.map((q) => q.join(",")).join(" L"));
        const last = pts[pts.length - 1];
        watchDot.current?.setAttribute("cx", String(last[0]));
        watchDot.current?.setAttribute("cy", String(last[1]));
        watchDot.current?.setAttribute("opacity", "1");
        if (watchTxt.current) watchTxt.current.textContent = last[1] >= 84 ? t("home.orders.hit") : t("home.orders.watching");
      }
      const close = closeRef.current;
      if (close) {
        const lit = close.getBoundingClientRect().top < innerHeight * 0.6;
        close.classList.toggle("lit", lit);
        if (scrimRef.current) scrimRef.current.style.opacity = lit ? "0.25" : "1";
      }
    };
    const onScroll = () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(measure);
      }
    };
    measure();
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onScroll);
    return () => {
      removeEventListener("scroll", onScroll);
      removeEventListener("resize", onScroll);
    };
  }, [t]);

  // headings stretch in (62% -> 112% width) as they enter
  useEffect(() => {
    const hs = [...(mainRef.current?.querySelectorAll<HTMLElement>("h2.pre") ?? [])];
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      hs.forEach((h) => h.classList.remove("pre"));
      setMarketSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.classList.remove("pre");
          if ((e.target as HTMLElement).dataset.market) setTimeout(() => setMarketSeen(true), 250);
          io.unobserve(e.target);
        }),
      { threshold: 0.4 },
    );
    hs.forEach((h) => io.observe(h));
    return () => io.disconnect();
  }, []);

  const at = data ? new Date(data.at) : null;
  const atText = at ? at.toLocaleString(undefined, { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }) : "";
  const totals = data?.totals;

  return (
    <>
      <TunnelScene mode="home" />
      <div className="home-scrim" ref={scrimRef} aria-hidden="true" />
      <main className="home" ref={mainRef}>
        <section className="hero" data-st="0">
          <div className="hero-copy">
            <h1 className="warp-in">{t("home.hero.title")}</h1>
            <p className="sub">{t("home.hero.sub")}</p>
            <div className="ctas">
              <button className="btn btn-p" type="button" onClick={() => rentRef.current?.rent()}>{t("rent.cta")}</button>
              <a className="btn btn-s" href="#market">{t("home.hero.prices")}</a>
            </div>
          </div>
          <div className="spacer" />
          <div ref={rentBoxWrap} className="hero-rent">
            <RentBox
              id="rent"
              cards={data?.cards ?? null}
              cardsError={error}
              card={card}
              onCard={setCard}
              setup={setup}
              onSetup={pickSetup}
              onChange={onRentChange}
              handle={rentRef}
              readQuery
            />
          </div>
        </section>

        <section className="st" data-st="1" id="wallet">
          <div className="panel-h">
            <h2 className="pre">{t("home.wallet.title")}</h2>
            <p className="lead">{t("home.wallet.lead")}</p>
          </div>
        </section>

        <section className="st" data-st="2" id="topup">
          <div className="panel-h">
            <p className="lead">{t("home.topup.lead")}</p>
          </div>
        </section>

        <section className="st" data-st="3" id="start">
          <div className="panel-h">
            <p className="lead">{t("home.start.lead")}</p>
            <p className="note">{t("home.start.note")}</p>
            <div className="clock" aria-hidden="true">
              <div className="ring" ref={clockRing} />
              <span ref={clockTxt}>{t("home.start.waiting")}</span>
            </div>
          </div>
        </section>

        <section className="st market" data-st="4" id="market">
          <div className="panel-h">
            <h2 className="pre" data-market="1">
              {totals
                ? fill(t("home.market.title"), {
                    free: <Roll className="tot" text={marketSeen ? String(totals.available) : String(totals.available).replace(/\d/g, "0")} />,
                    total: <Roll className="tot" text={marketSeen ? String(totals.total) : String(totals.total).replace(/\d/g, "0")} />,
                  })
                : fill(t("home.market.title"), { free: "…", total: "…" })}
            </h2>
            <p>{t("home.market.body")}</p>
            {error && !data ? (
              <p className="error" role="alert">{error}</p>
            ) : (
              <table className="mkt">
                {at && <caption>{t("home.market.caption", { time: atText })} · <Link href="/market">{t("home.market.all")}</Link></caption>}
                <thead>
                  <tr>
                    <th scope="col">{t("home.market.colCard")}</th>
                    <th scope="col" className="n">{t("home.market.colHour")}</th>
                    <th scope="col" className="n ps">{t("home.market.colSecond")}</th>
                    <th scope="col" className="n">{t("home.market.colFree")}</th>
                  </tr>
                </thead>
                <tbody>
                  {!data &&
                    Array.from({ length: 6 }, (_, i) => (
                      <tr key={i} className="sk-row" aria-hidden="true">
                        <td colSpan={4}><span className="skeleton" style={{ display: "block", height: 18 }} /></td>
                      </tr>
                    ))}
                  {data && !top.length && (
                    <tr><td colSpan={4} className="muted">{t("home.market.empty")}</td></tr>
                  )}
                  {top.map((c) => (
                    <tr
                      key={c.key}
                      tabIndex={0}
                      className={c.key === card ? "sel" : undefined}
                      aria-selected={c.key === card}
                      aria-label={t("home.market.pick", { name: c.name })}
                      onMouseEnter={() => setTunnel({ hover: c.key })}
                      onMouseLeave={() => setTunnel({ hover: null })}
                      onFocus={() => setTunnel({ hover: c.key })}
                      onBlur={() => setTunnel({ hover: null })}
                      onClick={() => pickCard(c.key)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          pickCard(c.key);
                        }
                      }}
                    >
                      <td><span className="cardname">{c.name}</span></td>
                      <td className="n">${c.usdPerHour.toFixed(2)}</td>
                      <td className="n ps">${c.usdPerSecond.toFixed(6)}</td>
                      <td className="n">
                        {t("home.market.freeCell", { free: c.available, total: c.total })}
                        <span className="bar"><i style={{ width: `${(c.available / Math.max(1, c.total)) * 100}%` }} /></span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        <section className="st" data-st="5" id="machines">
          <div className="panel-h">
            <h2 className="pre">{t("home.setups.title")}</h2>
            <p>{t("home.setups.body")}</p>
            <div className="setchips" role="radiogroup" aria-label={t("rent.setup")}>
              {SETUPS.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={s.id === setup}
                  className="rb-chip"
                  onClick={() => pickSetup(s.id)}
                  onMouseEnter={() => setTunnel({ hoverSetup: i })}
                  onMouseLeave={() => setTunnel({ hoverSetup: -1 })}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="st" data-st="6" id="agents">
          <div className="panel-h">
            <h2 className="pre">{t("home.agents.title")}</h2>
            <p>{t("home.agents.body")}</p>
            <Link className="more" href="/agents">{t("home.agents.link")}</Link>
            <h3>{t("home.orders.title")}</h3>
            <p>{t("home.orders.body")}</p>
            <div className="watch" aria-hidden="true">
              <svg viewBox="0 0 440 120">
                <line x1="0" x2="440" y1="84" y2="84" stroke="#FC4F00" strokeWidth="2" strokeDasharray="6 6" />
                <path ref={watchPath} d="" fill="none" stroke="#F2F1ED" strokeWidth="2.5" strokeLinejoin="round" />
                <circle ref={watchDot} r="6" fill="#FC4F00" cx="0" cy="0" opacity="0" />
              </svg>
              <div className="row"><span>{t("home.orders.yourPrice")}</span><span ref={watchTxt}>{t("home.orders.watching")}</span></div>
            </div>
            <Link className="more" href="/orders">{t("home.orders.link")}</Link>
          </div>
        </section>

        <section className="st" data-st="7" id="warp">
          <div className="panel-h">
            <h2 className="pre">{t("home.coin.title")}</h2>
            <div className="mark" aria-hidden="true"><s>25%</s><b>15%</b></div>
            <p>{t("home.coin.body")}</p>
            <div className="coinrow">
              <span className="coinnote">{t("home.coin.pill")}</span>
              <Link className="more" href="/coin">{t("home.coin.link")}</Link>
            </div>
          </div>
        </section>

        <section className="st" data-st="8" id="faq">
          <div className="panel-h faq">
            {([1, 2, 3] as const).map((n) => (
              <details key={n}>
                <summary>{t(`home.faq.q${n}`)}</summary>
                <p>{t(`home.faq.a${n}`)}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="st close" data-st="9" id="close" ref={closeRef}>
          <div className="panel-h">
            <h2 className="pre">{t("home.close.title")}</h2>
            <CloseButton />
          </div>
        </section>
      </main>
      <style href="warp-home" precedence="default">{HOME_CSS}</style>
    </>
  );
}

function CloseButton() {
  const t = useT();
  const { publicKey, connecting } = useWallet();
  const { setVisible } = useWalletModal();
  const { account, signIn, signingIn } = useAccount();
  if (account) return <Link className="btn btn-p" href="/account#topup">{t("home.close.topup")}</Link>;
  if (publicKey)
    return (
      <button className="btn btn-p" type="button" onClick={() => void signIn()} disabled={signingIn}>
        {signingIn ? t("wallet.signing") : t("wallet.signIn")}
      </button>
    );
  return (
    <button className="btn btn-p" type="button" onClick={() => setVisible(true)} disabled={connecting}>
      {connecting ? t("wallet.connecting") : t("wallet.connect")}
    </button>
  );
}
