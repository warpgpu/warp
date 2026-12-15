"use client";
import Link from "next/link";
import type { Key } from "@/lib/i18n";
import { useT } from "@/components/i18n";
import { C, Code, DocHead, DocShell, Toc, useFlyIn } from "./ui";

export interface DocsProps {
  site: string;
  mode: string;
  minTopupUsd: number;
  maxTopupUsd: number;
  dryGrantUsd: number;
  maxLivePerWallet: number;
}

type Auth = "public" | "signed" | "cookie" | "key" | "cron";
type Route = [method: "GET" | "POST" | "DELETE", path: string, auth: Auth, what: Key];

// Every route in app/api/**. Keep in step with the route files.
const ROUTES: { group: Key; rows: Route[] }[] = [
  {
    group: "docs.api.group.signin",
    rows: [
      ["POST", "/api/auth/nonce", "public", "docs.api.r.nonce"],
      ["POST", "/api/auth/verify", "public", "docs.api.r.verify"],
      ["POST", "/api/auth/logout", "cookie", "docs.api.r.logout"],
    ],
  },
  {
    group: "docs.api.group.account",
    rows: [
      ["GET", "/api/account", "signed", "docs.api.r.account"],
      ["POST", "/api/topups", "signed", "docs.api.r.topupCreate"],
      ["GET", "/api/topups/{id}", "signed", "docs.api.r.topupCheck"],
      ["GET", "/api/export?kind=rentals|ledger", "signed", "docs.api.r.export"],
    ],
  },
  {
    group: "docs.api.group.market",
    rows: [
      ["GET", "/api/gpus", "public", "docs.api.r.gpus"],
      ["GET", "/api/gpus/history?key=&days=", "public", "docs.api.r.history"],
      ["GET", "/api/estimate?job=&amount=&card=", "public", "docs.api.r.estimate"],
    ],
  },
  {
    group: "docs.api.group.machines",
    rows: [
      ["GET", "/api/machines", "signed", "docs.api.r.machinesList"],
      ["POST", "/api/machines", "signed", "docs.api.r.rent"],
      ["GET", "/api/machines/{id}", "signed", "docs.api.r.machine"],
      ["POST", "/api/machines/{id}/stop", "signed", "docs.api.r.stop"],
    ],
  },
  {
    group: "docs.api.group.orders",
    rows: [
      ["GET", "/api/orders", "signed", "docs.api.r.ordersList"],
      ["POST", "/api/orders", "signed", "docs.api.r.orderPlace"],
      ["DELETE", "/api/orders/{id}", "signed", "docs.api.r.orderCancel"],
      ["POST", "/api/orders/{id}/extend", "signed", "docs.api.r.orderExtend"],
    ],
  },
  {
    group: "docs.api.group.setups",
    rows: [
      ["GET", "/api/setups", "signed", "docs.api.r.setupsList"],
      ["POST", "/api/setups", "signed", "docs.api.r.setupSave"],
      ["DELETE", "/api/setups/{id}", "signed", "docs.api.r.setupDelete"],
    ],
  },
  {
    group: "docs.api.group.keys",
    rows: [
      ["GET", "/api/keys", "signed", "docs.api.r.keysList"],
      ["POST", "/api/keys", "signed", "docs.api.r.keyCreate"],
      ["DELETE", "/api/keys/{prefix}", "signed", "docs.api.r.keyRevoke"],
    ],
  },
  {
    group: "docs.api.group.public",
    rows: [
      ["GET", "/api/live", "public", "docs.api.r.live"],
      ["GET", "/api/status", "public", "docs.api.r.status"],
    ],
  },
  { group: "docs.api.group.agents", rows: [["POST", "/api/mcp", "key", "docs.api.r.mcp"]] },
  { group: "docs.api.group.ops", rows: [["POST", "/api/sweep", "cron", "docs.api.r.sweep"]] },
];

const AUTH_KEY: Record<Auth, Key> = {
  public: "docs.api.auth.public",
  signed: "docs.api.auth.signed",
  cookie: "docs.api.auth.cookie",
  key: "docs.api.auth.key",
  cron: "docs.api.auth.cron",
};

// Names and defaults from .env.example. Secrets show as empty.
const SETTINGS: [name: string, def: string][] = [
  ["LAUNCH_MODE", "dry"],
  ["SITE_URL", "http://localhost:3210"],
  ["DATABASE_URL", "postgres://warp@localhost:54329/warp"],
  ["SOLANA_RPC", "https://api.mainnet-beta.solana.com"],
  ["NEXT_PUBLIC_SOLANA_RPC", "https://api.mainnet-beta.solana.com"],
  ["TREASURY_WALLET", ""],
  ["USDC_MINT", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"],
  ["WARP_MINT", ""],
  ["WARP_HOLDER_MIN_ATOMS", "1"],
  ["MIN_TOPUP_USD", "1"],
  ["MAX_TOPUP_USD", "500"],
  ["DRY_GRANT_USD", "5"],
  ["AKASH_MNEMONIC", ""],
  ["LIVE_WALLETS", ""],
  ["MAX_LIVE_PER_WALLET", "3"],
  ["SWEEP_SECRET", ""],
  ["GITHUB_URL", "https://github.com/warpgpu/warp"],
  ["X_URL", "https://x.com/warpgpu"],
];

const money = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function DocsPage(p: DocsProps) {
  const t = useT();
  const ref = useFlyIn();
  const auth = `-H "Authorization: Bearer $WARP_API_KEY"`;
  const steps: { title: Key; body: string; extra?: string; wide?: boolean }[] = [
    { title: "docs.how.signin.title", body: t("docs.how.signin.body") },
    { title: "docs.how.topup.title", body: t("docs.how.topup.body", { min: money(p.minTopupUsd), max: money(p.maxTopupUsd) }), extra: t("docs.how.topup.late") },
    { title: "docs.how.billing.title", body: t("docs.how.billing.body") },
    { title: "docs.how.sweep.title", body: t("docs.how.sweep.body"), extra: `${t("docs.how.sweep.page")} ${t("docs.how.sweep.start", { n: p.maxLivePerWallet })}` },
    { title: "docs.how.cancel.title", body: t("docs.how.cancel.body") },
    { title: "docs.how.credit.title", body: t("docs.how.credit.body") },
    { title: "docs.how.price.title", body: t("docs.how.price.body") },
    { title: "docs.how.dry.title", body: t("docs.how.dry.body", { grant: money(p.dryGrantUsd) }), extra: t("docs.mode", { mode: p.mode }) },
  ];
  return (
    <DocShell>
      <DocHead kicker={t("docs.kicker")} title={t("docs.title")} sub={t("docs.sub")} />
      <div className="dc-layout" ref={ref}>
        <Toc
          items={[
            { id: "how", label: t("docs.how.title") },
            { id: "api", label: t("docs.api.title") },
            { id: "curl", label: t("docs.flow.title") },
            { id: "settings", label: t("docs.settings.title") },
          ]}
        />
        <div className="dc-main">
          <section id="how" className="dc-sec panel dc-fly" aria-labelledby="how-h">
            <h2 id="how-h">{t("docs.how.title")}</h2>
            <ol className="dc-steps" style={{ listStyle: "none", padding: 0, margin: "18px 0 0" }}>
              {steps.map((s, i) => (
                <li key={s.title} className="dc-step dc-fly" style={{ ["--i" as string]: i }}>
                  <span className="dc-step-n" aria-hidden="true">{i + 1}</span>
                  <h3>{t(s.title)}</h3>
                  <p>{s.body}</p>
                  {s.extra && <p className="dc-extra">{s.extra}</p>}
                </li>
              ))}
            </ol>
          </section>

          <section id="api" className="dc-sec panel dc-fly" aria-labelledby="api-h">
            <h2 id="api-h">{t("docs.api.title")}</h2>
            <p className="dc-muted">{t("docs.api.sub")} {t("docs.api.json")}</p>
            <h3 style={{ marginTop: 18 }}>{t("docs.api.authTitle")}</h3>
            <p className="dc-muted">{t("docs.api.authBody")}</p>
            <Code code={`Authorization: Bearer warp_...`} lang="http" />
            <div className="dc-table-wrap">
              <table className="dc-table">
                <thead>
                  <tr>
                    <th scope="col">{t("docs.api.col.method")}</th>
                    <th scope="col">{t("docs.api.col.path")}</th>
                    <th scope="col">{t("docs.api.col.auth")}</th>
                    <th scope="col">{t("docs.api.col.what")}</th>
                  </tr>
                </thead>
                <tbody>
                  {ROUTES.map((g) => [
                    <tr key={g.group} className="dc-group"><td colSpan={4}>{t(g.group)}</td></tr>,
                    ...g.rows.map(([m, path, a, what]) => (
                      <tr key={m + path}>
                        <td><span className={`dc-method ${m.toLowerCase()}`}>{m}</span></td>
                        <td className="dc-path">{path}</td>
                        <td data-k={t("docs.api.col.auth")}><span className={`dc-auth ${a === "public" ? "open" : ""}`}>{t(AUTH_KEY[a])}</span></td>
                        <td data-k={t("docs.api.col.what")}>{t(what)}</td>
                      </tr>
                    )),
                  ])}
                </tbody>
              </table>
            </div>
            <p className="notice dc-note">{t("docs.api.limitNote")}</p>
          </section>

          <section id="curl" className="dc-sec panel dc-fly" aria-labelledby="curl-h">
            <h2 id="curl-h">{t("docs.flow.title")}</h2>
            <p className="dc-muted">{t("docs.flow.sub")}</p>
            <ol className="dc-flow">
              <li>
                <p>{t("docs.flow.s1")} <Link href="/account">{t("docs.flow.s1link")}</Link></p>
                <Code code={`export WARP=${p.site}\nexport WARP_API_KEY=warp_...`} />
              </li>
              <li>
                <p>{t("docs.flow.s2")}</p>
                <Code code={`curl -s $WARP/api/gpus`} />
              </li>
              <li>
                <p>{t("docs.flow.s3")}</p>
                <Code
                  code={`curl -s -X POST $WARP/api/machines \\\n  ${auth} \\\n  -H "content-type: application/json" \\\n  -d '{"card":"a100/80Gi","setup":"jupyter","capMinutes":30}'\n# {"id":"m_ab12cd34ef56","dry":true}`}
                />
              </li>
              <li>
                <p>{t("docs.flow.s4")}</p>
                <Code code={`curl -s $WARP/api/machines/m_ab12cd34ef56 \\\n  ${auth}\n# {"machine":{"status":"running","url":"https://...", ...}}`} />
              </li>
              <li>
                <p>{t("docs.flow.s5")}</p>
                <Code code={`curl -s -X POST $WARP/api/machines/m_ab12cd34ef56/stop \\\n  ${auth}\n# {"stopped":true,"spentMicro":"...","balanceMicro":"..."}`} />
              </li>
            </ol>
          </section>

          <section id="settings" className="dc-sec panel dc-fly" aria-labelledby="settings-h">
            <h2 id="settings-h">{t("docs.settings.title")}</h2>
            <p className="dc-muted">{t("docs.settings.sub")}</p>
            <div className="dc-table-wrap">
              <table className="dc-table">
                <thead>
                  <tr>
                    <th scope="col">{t("docs.settings.col.name")}</th>
                    <th scope="col">{t("docs.settings.col.default")}</th>
                    <th scope="col">{t("docs.settings.col.what")}</th>
                  </tr>
                </thead>
                <tbody>
                  {SETTINGS.map(([name, def]) => (
                    <tr key={name}>
                      <td className="dc-path">{name}</td>
                      <td data-k={t("docs.settings.col.default")}>{def ? <C>{def}</C> : <span className="dc-muted">{t("docs.settings.empty")}</span>}</td>
                      <td data-k={t("docs.settings.col.what")}>{t(`docs.settings.s.${name}` as Key)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </DocShell>
  );
}
