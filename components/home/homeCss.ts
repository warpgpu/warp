// Home page styles, ported from design/opt-1-tunnel/index.html.
export const HOME_CSS = `
.home-scrim{position:fixed;inset:0;z-index:1;pointer-events:none;transition:opacity .8s;
  background:linear-gradient(90deg,rgba(12,12,12,.9) 0%,rgba(12,12,12,.72) 30%,rgba(12,12,12,0) 58%)}
.home{position:relative;z-index:2}
.home .hero{min-height:100vh;min-height:100svh;padding:104px var(--pad-x) 28px;display:flex;flex-direction:column}
.home .hero-copy{max-width:640px}
.home .hero h1{font-size:clamp(36px,3.7vw,56px);line-height:1;margin:0 0 18px;text-shadow:0 2px 24px rgba(0,0,0,.55)}
.home .sub{font-size:17px;max-width:540px;color:#E4E2DB;margin:0 0 22px;text-shadow:0 1px 14px rgba(0,0,0,.7)}
.home .ctas{display:flex;gap:12px;flex-wrap:wrap}
.home .spacer{flex:1;min-height:24px}
.home .hero-rent{margin-top:auto;scroll-margin:96px}

.home .st{min-height:110vh;padding:16vh var(--pad-x);display:flex;align-items:center}
.home .panel-h{max-width:560px}
.home h2{font-size:clamp(32px,3.6vw,54px);line-height:1.02;letter-spacing:-.02em;margin:0 0 20px;
  transition:font-stretch 1.1s var(--ease-warp),letter-spacing 1.1s var(--ease-warp),opacity .8s}
.home h2.pre{font-stretch:62%;letter-spacing:.06em;opacity:.15}
.home h3{font-size:26px;font-weight:750;font-stretch:108%;margin:36px 0 10px;letter-spacing:-.01em}
.home .lead{font-size:22px;line-height:1.45;margin:0 0 16px}
.home .st p{color:#E4E2DB}
.home .note{color:var(--muted)!important;font-size:16px}
.home .clock{display:flex;gap:18px;align-items:center;margin-top:24px}
.home .clock .ring{flex:none;width:58px;height:58px;border-radius:50%;background:conic-gradient(var(--orange) calc(var(--p,0)*1turn),#2b2b2b 0);
  -webkit-mask:radial-gradient(circle,transparent 0 21px,#000 22px);mask:radial-gradient(circle,transparent 0 21px,#000 22px)}
.home .clock span{font-size:15px;color:var(--muted)}
.home .more{display:inline-block;margin-top:4px;color:var(--bone);font-weight:650;text-decoration:none;border-bottom:2px solid var(--orange);padding-bottom:2px;
  transition:color .18s,border-color .18s}
.home .more::after{content:" \\2192";display:inline-block;transition:transform .35s var(--ease-warp)}
.home .more:hover{color:var(--orange-2)} .home .more:hover::after{transform:translateX(5px) scaleX(1.4)}

.home .market .panel-h{max-width:720px}
.home .mkt{width:100%;border-collapse:collapse;margin-top:26px;font-variant-numeric:tabular-nums;background:rgba(14,14,14,.72);
  backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border-radius:16px;overflow:hidden}
.home .mkt caption{caption-side:bottom;text-align:left;color:var(--muted);font-size:14px;padding:12px 4px}
.home .mkt caption a{color:var(--fog)} .home .mkt caption a:hover{color:var(--bone)}
.home .mkt th{font-weight:500;color:var(--muted);font-size:14px;text-align:left;padding:12px 16px;border-bottom:1px solid #2d2d2d}
.home .mkt td{padding:13px 16px;border-bottom:1px solid #222;transition:background-color .2s,color .2s}
.home .mkt td.n,.home .mkt th.n{text-align:right;white-space:nowrap}
.home .mkt tbody tr{cursor:pointer;transition:transform .25s var(--ease-warp)}
.home .mkt tbody tr.sk-row{cursor:default}
.home .mkt tbody tr:not(.sk-row):hover td,.home .mkt tbody tr:focus-visible td{background:rgba(252,79,0,.12)}
.home .mkt tbody tr:not(.sk-row):hover{transform:translateX(6px)}
.home .mkt tbody tr:focus-visible{outline:2px solid var(--bone);outline-offset:-2px}
.home .mkt tbody tr.sel td:first-child{box-shadow:inset 3px 0 0 var(--orange)}
.home .mkt td .bar{display:inline-block;height:6px;border-radius:3px;background:#3a3a3a;width:64px;vertical-align:middle;margin-left:10px;overflow:hidden}
.home .mkt td .bar i{display:block;height:100%;background:var(--bone)}
.home .cardname{font-weight:650}
.home .tot{font-weight:800}

.home .setchips{display:flex;flex-wrap:wrap;gap:8px;margin-top:22px}
.home .setchips .rb-chip{font:inherit;font-size:15px;font-weight:550;color:var(--fog);background:#1d1d1d;border:1.5px solid #3c3c3c;border-radius:999px;padding:9px 15px;cursor:pointer;
  transition:transform .15s,border-color .2s,background-color .2s,color .2s}
.home .setchips .rb-chip:hover{border-color:#7a7a7a;color:var(--bone)}
.home .setchips .rb-chip:active{transform:scale(.94)}
.home .setchips .rb-chip[aria-checked="true"]{background:var(--bone);color:var(--ink);border-color:var(--bone)}
.home .watch{margin:18px 0;background:rgba(14,14,14,.7);border:1px solid #2a2a2a;border-radius:16px;padding:14px 16px 8px;max-width:460px}
.home .watch svg{width:100%;height:auto;display:block}
.home .watch .row{display:flex;justify-content:space-between;gap:12px;font-size:14px;color:var(--muted)}
.home .coinrow{display:flex;gap:18px;align-items:center;flex-wrap:wrap;margin-top:12px}
.home .coinnote{display:inline-flex;align-items:center;padding:8px 14px;border-radius:999px;border:1.5px dashed rgba(242,241,237,.45);color:var(--fog);font-size:15px}
.home .mark{display:flex;gap:12px;align-items:baseline;margin:18px 0 6px}
.home .mark s{color:var(--muted);font-size:28px;font-weight:700}
.home .mark b{font-size:56px;font-weight:850;font-stretch:120%;color:var(--orange);line-height:1}

.home .faq{width:100%}
.home details{border-top:1px solid #2d2d2d;padding:4px 0}
.home details:last-child{border-bottom:1px solid #2d2d2d}
.home summary{list-style:none;cursor:pointer;font-size:21px;font-weight:650;padding:16px 36px 16px 0;position:relative;transition:color .2s}
.home summary::-webkit-details-marker{display:none}
.home summary:hover{color:#fff}
.home summary::after{content:"";position:absolute;right:6px;top:50%;width:14px;height:14px;margin-top:-7px;
  background:linear-gradient(var(--orange),var(--orange)) center/100% 2px no-repeat,linear-gradient(var(--orange),var(--orange)) center/2px 100% no-repeat;
  transition:transform .35s cubic-bezier(.2,.8,.2,1.3)}
.home details[open] summary::after{transform:rotate(135deg)}
.home details p{margin:0 0 18px;max-width:520px;animation:home-ans .45s var(--ease-warp)}
@keyframes home-ans{from{opacity:0;transform:translateY(-6px);clip-path:inset(0 0 100% 0)}to{opacity:1;transform:none;clip-path:inset(0)}}

/* close: the tunnel exit fills with white light (CSS light too, so it reads without WebGL) */
.home .close{min-height:120vh;justify-content:center;text-align:center;position:relative}
.home .close::before{content:"";position:absolute;inset:0;z-index:-1;opacity:0;transition:opacity 1s ease;
  background:radial-gradient(ellipse 60% 55% at 50% 50%,#fffaf2 0%,#fbe6d4 38%,rgba(252,120,40,.55) 70%,rgba(12,12,12,0) 100%)}
.home .close.lit::before{opacity:1}
.home .close .panel-h{max-width:760px;margin:0 auto}
.home .close h2{font-size:clamp(38px,5vw,76px);color:var(--bone)}
.home .close.lit h2{color:var(--ink)}
.home .close .btn-p{font-size:18px;padding:16px 30px}
.home .close.lit .btn-p{background:var(--ink);color:var(--bone)}
.home .close.lit .btn-p:hover{background:#2a2a2a}
.home .close.lit .btn-p:focus-visible{outline-color:var(--ink)}

@media (max-width:760px){
  .home-scrim{background:linear-gradient(180deg,rgba(12,12,12,.8) 0%,rgba(12,12,12,.4) 50%,rgba(12,12,12,.6) 100%)}
  .home .hero{padding-top:92px}
  .home .hero h1{font-size:33px;font-stretch:104%}
  .home .sub{font-size:16px}
  .home .spacer{min-height:34vh}
  .home .st{min-height:100vh;padding:12vh 20px}
  .home .panel-h{background:rgba(12,12,12,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);padding:20px;border-radius:18px;margin:0 -6px;max-width:100%}
  .home .close .panel-h{background:none;backdrop-filter:none;-webkit-backdrop-filter:none}
  .home .lead{font-size:19px}
  .home .mkt th.ps,.home .mkt td.ps{display:none}
  .home .mkt th,.home .mkt td{padding:11px 10px}
  .home .mkt td .bar{display:none}
  .home .mark b{font-size:44px}
}
@media (prefers-reduced-motion:reduce){
  .home h2.pre{font-stretch:112%;letter-spacing:-.02em;opacity:1}
}
`;
