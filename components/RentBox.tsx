"use client";
// The rent box, shared by every page that rents: card (live /api/gpus), setup,
// how long (5 min to 8 h), the live cost line, and the Rent button that runs
// the real flow: connect -> sign in -> POST /api/machines -> /m/<id>.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useImperativeHandle, useMemo, useState, type Ref } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { SETUPS, validImage, validSshKey, type SetupId } from "@/lib/setups";
import { useAccount } from "@/components/useAccount";
import { useT } from "@/components/i18n";
import { api } from "@/lib/client/pay";
import { Roll } from "@/components/home/Roll";
import { useGpus, type GpuCard } from "@/components/home/useGpus";
import { warp } from "@/components/tunnel/store";

export interface RentBoxState {
  card: GpuCard | null;
  setup: SetupId;
  minutes: number;
}
export interface RentBoxHandle {
  rent: () => void;
}
export interface RentBoxProps {
  /** Cards from a parent that already fetched /api/gpus. Leave out and the box fetches them itself. */
  cards?: GpuCard[] | null;
  cardsError?: string | null;
  /** Controlled card key (e.g. "a100/80Gi"), or a key to preselect. */
  card?: string;
  initialCard?: string;
  onCard?: (key: string) => void;
  setup?: SetupId;
  initialSetup?: SetupId;
  onSetup?: (id: SetupId) => void;
  /** Called on every change, for the tunnel scene or a page summary. */
  onChange?: (s: RentBoxState) => void;
  /** Lets a page button (e.g. the hero) run the same rent flow. */
  handle?: Ref<RentBoxHandle>;
  id?: string;
  className?: string;
  /** Read ?card=&setup=&cap=&image=&port= from the address once (links from the market, saved setups). */
  readQuery?: boolean;
}

const DEFAULT_CARD = "a100/80Gi";
const STEPS = 96; // 96 x 5 min = 8 h

export function RentBox(props: RentBoxProps) {
  const t = useT();
  const router = useRouter();
  const { publicKey } = useWallet();
  const { setVisible } = useWalletModal();
  const { account, signIn, signingIn, error: signError } = useAccount();

  const own = useGpus(60_000, props.cards === undefined);
  const cards = props.cards !== undefined ? props.cards : own.data?.cards ?? null;
  const cardsError = props.cards !== undefined ? props.cardsError ?? null : own.error;

  const [cardLocal, setCardLocal] = useState<string>(props.initialCard ?? DEFAULT_CARD);
  const cardKey = props.card ?? cardLocal;
  const [setupLocal, setSetupLocal] = useState<SetupId>(props.initialSetup ?? "jupyter");
  const setup = props.setup ?? setupLocal;
  const [step, setStep] = useState(6); // 30 minutes
  const minutes = step * 5;
  const [image, setImage] = useState("");
  const [port, setPort] = useState("");
  const [sshKey, setSshKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ msg: string; credit: boolean } | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    if (!props.readQuery) return;
    const q = new URLSearchParams(window.location.search);
    const c = q.get("card");
    if (c) (props.onCard ?? setCardLocal)(c);
    const sId = q.get("setup");
    if (sId && SETUPS.some((x) => x.id === sId)) (props.onSetup ?? setSetupLocal)(sId as SetupId);
    const cap = Number(q.get("cap"));
    if (cap > 0) setStep(Math.min(STEPS, Math.max(1, Math.round(cap / 5))));
    if (q.get("image")) setImage(q.get("image")!);
    if (q.get("port")) setPort(q.get("port")!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const card = useMemo(() => {
    if (!cards?.length) return null;
    return cards.find((c) => c.key === cardKey) ?? cards.find((c) => c.key === DEFAULT_CARD) ?? cards[0];
  }, [cards, cardKey]);

  const pickCard = (k: string) => {
    setCardLocal(k);
    props.onCard?.(k);
    setErr(null);
  };
  const pickSetup = (id: SetupId) => {
    setSetupLocal(id);
    props.onSetup?.(id);
    setErr(null);
  };

  const { onChange } = props;
  useEffect(() => {
    onChange?.({ card, setup, minutes });
  }, [card, setup, minutes, onChange]);

  const dur = (m: number) => {
    if (m < 60) return t("rent.dur.min", { n: m });
    const h = Math.floor(m / 60), r = m % 60;
    const hs = h === 1 ? t("rent.dur.hour") : t("rent.dur.hours", { n: h });
    return r ? t("rent.dur.hm", { h: hs, m: r }) : hs;
  };
  const article = (name: string) => (/^(A|H|R|8|11|18|M)/.test(name) ? t("rent.an") : t("rent.a"));

  const imageBad = setup === "custom" && image.trim() !== "" && !validImage(image.trim());
  const portN = Number(port);
  const portBad = setup === "custom" && port !== "" && !(Number.isInteger(portN) && portN >= 1 && portN <= 65535);
  const keyBad = setup === "ssh" && sshKey.trim() !== "" && !validSshKey(sshKey);

  async function rent() {
    warp();
    setErr(null);
    setHint(null);
    if (!publicKey) {
      setVisible(true);
      setHint(t("rent.hint.connect"));
      return;
    }
    if (!card) return;
    if (setup === "custom" && (!validImage(image.trim()) || !(portN >= 1 && portN <= 65535))) {
      setErr({ msg: t("rent.err.custom"), credit: false });
      return;
    }
    if (setup === "ssh" && !validSshKey(sshKey)) {
      setErr({ msg: t("rent.err.ssh"), credit: false });
      return;
    }
    if (!account) {
      await signIn();
      // signIn refreshes the account; the next press rents. Keep the flow in one click when it worked.
      const r = await fetch("/api/account", { cache: "no-store" });
      if (!r.ok) return;
    }
    setBusy(true);
    try {
      const body: Record<string, unknown> = { card: card.key, setup, capMinutes: minutes };
      if (setup === "custom") Object.assign(body, { image: image.trim(), port: portN });
      if (setup === "ssh") body.sshKey = sshKey.trim();
      const r = await api<{ id: string; dry: boolean }>("/api/machines", { method: "POST", body: JSON.stringify(body) });
      router.push(`/m/${r.id}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr({ msg, credit: /credit/i.test(msg) });
      setBusy(false);
    }
  }
  useImperativeHandle(props.handle, () => ({ rent: () => void rent() }));

  const fill = ((step - 1) / (STEPS - 1)) * 100;
  const tk = Math.log(minutes / 5) / Math.log(96);
  const cost = card ? "$" + ((card.usdPerHour * minutes) / 60).toFixed(2) : "$0.00";
  const label = busy ? t("rent.starting") : signingIn ? t("wallet.signing") : t("rent.cta");

  return (
    <form
      id={props.id}
      className={`rentbox ${props.className ?? ""}`}
      style={{ ["--warpL" as string]: `${10 + tk * 60}%` }}
      onSubmit={(e) => {
        e.preventDefault();
        void rent();
      }}
      aria-busy={busy}
    >
      <div className="fld fld-card">
        <label htmlFor="rb-card">{t("rent.card")}</label>
        {cards ? (
          <select id="rb-card" value={card?.key ?? ""} onChange={(e) => pickCard(e.target.value)}>
            {cards.map((c) => (
              <option key={c.key} value={c.key}>
                {t("rent.option", { name: c.name, price: "$" + c.usdPerHour.toFixed(2) })}
              </option>
            ))}
          </select>
        ) : cardsError ? (
          <p className="rb-err" role="alert">{cardsError}</p>
        ) : (
          <div className="skeleton rb-sk" aria-label={t("rent.loading")} />
        )}
        <span className="free">
          {card ? (
            card.available ? (
              <><b>{card.available}</b> {t("rent.freeOf", { total: card.total })}</>
            ) : (
              t("rent.noneFree", { total: card.total })
            )
          ) : (
            " "
          )}
        </span>
      </div>

      <div className="fld fld-setup">
        <span className="lab" id="rb-setup-lab">{t("rent.setup")}</span>
        <div className="rb-chips" role="radiogroup" aria-labelledby="rb-setup-lab">
          {SETUPS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={s.id === setup}
              className="rb-chip"
              onClick={() => pickSetup(s.id)}
            >
              {s.name}
            </button>
          ))}
        </div>
      </div>

      <div className="fld fld-dur">
        <div className="durrow">
          <label htmlFor="rb-dur">{t("rent.howLong")}</label>
          <output htmlFor="rb-dur">{dur(minutes)}</output>
        </div>
        <input
          id="rb-dur"
          type="range"
          min={1}
          max={STEPS}
          step={1}
          value={step}
          aria-valuetext={dur(minutes)}
          onChange={(e) => setStep(+e.target.value)}
          style={{ ["--fill" as string]: `${fill}%`, ["--glow" as string]: `${(tk * 10).toFixed(1)}px` }}
        />
        <div className="ticks"><span>{t("rent.min5")}</span><span>{t("rent.h8")}</span></div>
      </div>

      {setup === "custom" && (
        <div className="rb-extra">
          <div className="rb-x-img">
            <label htmlFor="rb-image">{t("rent.image")}</label>
            <input id="rb-image" className="input" placeholder="ghcr.io/you/app:latest" value={image} onChange={(e) => setImage(e.target.value)} aria-invalid={imageBad} autoComplete="off" spellCheck={false} />
            {imageBad && <span className="rb-err">{t("rent.err.image")}</span>}
          </div>
          <div className="rb-x-port">
            <label htmlFor="rb-port">{t("rent.port")}</label>
            <input id="rb-port" className="input" inputMode="numeric" placeholder="8080" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, "").slice(0, 5))} aria-invalid={portBad} />
            {portBad && <span className="rb-err">{t("rent.err.port")}</span>}
          </div>
        </div>
      )}
      {setup === "ssh" && (
        <div className="rb-extra">
          <div className="rb-x-key">
            <label htmlFor="rb-key">{t("rent.sshKey")}</label>
            <textarea id="rb-key" className="input" rows={2} placeholder="ssh-ed25519 AAAA… you@laptop" value={sshKey} onChange={(e) => setSshKey(e.target.value)} aria-invalid={keyBad} spellCheck={false} />
            {keyBad && <span className="rb-err">{t("rent.err.ssh")}</span>}
          </div>
        </div>
      )}

      <div className="costrow">
        <p className="costline" aria-live="polite">
          <span className="big">
            {card ? (
              <>
                {t("rent.costLine", { duration: dur(minutes), article: article(card.name), card: card.name })} <Roll text={cost} />.
              </>
            ) : (
              <span className="skeleton rb-sk-line" />
            )}
          </span>
          {t("rent.costNote")}
          <small>
            {card ? (
              <>
                <Roll text={"$" + card.usdPerSecond.toFixed(6)} /> {t("rent.perSecond")}, <Roll text={"$" + card.usdPerHour.toFixed(2)} /> {t("rent.perHour")}
              </>
            ) : (
              " "
            )}
          </small>
        </p>
        <button className="btn btn-p rb-go" type="submit" disabled={busy || signingIn || !card}>
          {label}
        </button>
      </div>

      {(err || hint || signError) && (
        <div className="rb-msg" role={err || signError ? "alert" : "status"}>
          {err ? (
            <span className="rb-err">
              {err.msg}
              {err.credit && (
                <> <Link href="/account#topup">{t("rent.topup")}</Link></>
              )}
            </span>
          ) : signError ? (
            <span className="rb-err">{signError}</span>
          ) : (
            <span className="muted">{hint}</span>
          )}
        </div>
      )}

      <style href="warp-rentbox" precedence="default">{`
.rentbox{position:relative;background:rgba(18,18,18,.82);backdrop-filter:blur(14px) saturate(1.2);-webkit-backdrop-filter:blur(14px);
  border:1px solid rgba(242,241,237,.14);border-radius:22px;padding:18px 24px;display:grid;grid-template-columns:1.05fr 1.6fr 1.25fr;gap:14px 28px;
  box-shadow:0 30px 80px rgba(0,0,0,.5)}
.rentbox::before{content:"";position:absolute;left:24px;right:24px;top:-1px;height:2px;border-radius:2px;
  background:linear-gradient(90deg,transparent,var(--orange) var(--warpL,30%),transparent calc(var(--warpL,30%) + 20%));opacity:.9;transition:background .3s}
.rentbox .fld>label,.rentbox .fld>.lab,.rentbox .rb-extra label{display:block;font-size:14px;color:var(--muted);margin-bottom:8px}
.rentbox select{width:100%;font:inherit;font-weight:650;font-size:17px;color:var(--bone);background:#1d1d1d;border:1.5px solid #3c3c3c;border-radius:12px;padding:11px 40px 11px 14px;
  appearance:none;-webkit-appearance:none;cursor:pointer;transition:border-color .2s,box-shadow .2s;
  background-image:linear-gradient(45deg,transparent 50%,var(--fog) 50%),linear-gradient(135deg,var(--fog) 50%,transparent 50%);
  background-position:calc(100% - 20px) 52%,calc(100% - 14px) 52%;background-size:6px 6px;background-repeat:no-repeat}
.rentbox select:hover{border-color:#6a6a6a}
.rentbox select:focus{border-color:var(--orange);box-shadow:0 0 0 4px rgba(252,79,0,.18);outline:none}
.rentbox .rb-sk{height:49px;border-radius:12px}
.rentbox .rb-sk-line{display:inline-block;width:80%;height:1em}
.rentbox .free{display:block;margin-top:8px;font-size:14px;color:var(--muted)}
.rentbox .free b{color:var(--bone);font-weight:650}
.rentbox .rb-chips{display:flex;flex-wrap:wrap;gap:7px}
.rentbox .rb-chip{font:inherit;font-size:14px;font-weight:550;color:var(--fog);background:#1d1d1d;border:1.5px solid #3c3c3c;border-radius:999px;padding:7px 13px;cursor:pointer;
  transition:transform .15s,border-color .2s,background-color .2s,color .2s}
.rentbox .rb-chip:hover{border-color:#7a7a7a;color:var(--bone)}
.rentbox .rb-chip:active{transform:scale(.94)}
.rentbox .rb-chip[aria-checked="true"]{background:var(--bone);color:var(--ink);border-color:var(--bone)}
.rentbox .durrow{display:flex;align-items:baseline;justify-content:space-between;margin-bottom:8px}
.rentbox .durrow label{font-size:14px;color:var(--muted)}
.rentbox .durrow output{font-weight:650;font-size:17px}
.rentbox input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:28px;background:transparent;cursor:pointer;margin:0}
.rentbox input[type=range]::-webkit-slider-runnable-track{height:6px;border-radius:6px;background:linear-gradient(90deg,var(--orange) 0 var(--fill,20%),#3a3a3a var(--fill,20%))}
.rentbox input[type=range]::-moz-range-track{height:6px;border-radius:6px;background:linear-gradient(90deg,var(--orange) 0 var(--fill,20%),#3a3a3a var(--fill,20%))}
.rentbox input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:22px;height:22px;margin-top:-8px;border-radius:50%;background:var(--bone);border:0;
  box-shadow:0 0 0 calc(3px + var(--glow,0px)) rgba(252,79,0,.35);transition:box-shadow .2s,transform .15s}
.rentbox input[type=range]:active::-webkit-slider-thumb{transform:scale(1.15)}
.rentbox input[type=range]::-moz-range-thumb{width:22px;height:22px;border-radius:50%;background:var(--bone);border:0}
.rentbox input[type=range]:focus-visible{outline:2px solid var(--bone);outline-offset:4px}
.rentbox .ticks{display:flex;justify-content:space-between;font-size:13px;color:var(--muted);margin-top:2px}
.rentbox .rb-extra{grid-column:1/-1;display:grid;grid-template-columns:2fr 1fr;gap:14px 20px;animation:rb-in .4s var(--ease-warp) both}
.rentbox .rb-x-key{grid-column:1/-1}
.rentbox textarea.input{resize:vertical;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px}
@keyframes rb-in{from{opacity:0;transform:scaleY(.6);transform-origin:top}to{opacity:1;transform:none}}
.rentbox .costrow{grid-column:1/-1;display:flex;align-items:center;gap:24px;border-top:1px solid rgba(242,241,237,.12);padding-top:12px}
.rentbox .costline{margin:0;font-size:16px;line-height:1.45;flex:1;color:#E4E2DB}
.rentbox .costline .big{display:block;font-weight:800;font-stretch:110%;font-size:23px;color:var(--bone)}
.rentbox .costline small{display:block;font-size:14px;color:var(--muted);margin-top:2px}
.rentbox .rb-msg{grid-column:1/-1;font-size:15px;margin-top:-4px}
.rentbox .rb-err{color:var(--bad);font-size:14px;display:block;margin-top:6px}
.rentbox .rb-msg .rb-err{font-size:15px;margin:0}
.rentbox .rb-msg a{color:var(--orange-2);font-weight:650}
@media (max-width:1100px){
  .rentbox{grid-template-columns:1fr 1fr}
  .rentbox .fld-setup{grid-column:1/-1;order:3}
  .rentbox .fld-dur{order:2}
  .rentbox .rb-extra{order:4}
  .rentbox .costrow{order:5}
  .rentbox .rb-msg{order:6}
}
@media (max-width:760px){
  .rentbox{grid-template-columns:1fr;padding:18px;gap:16px}
  .rentbox .rb-extra{grid-template-columns:1fr}
  .rentbox .costrow{flex-direction:column;align-items:stretch;gap:14px}
  .rentbox .costrow .btn{width:100%;justify-content:center}
  .rentbox .costline .big{font-size:21px}
}
      `}</style>
    </form>
  );
}
export default RentBox;
