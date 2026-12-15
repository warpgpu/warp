"use client";
import Link from "next/link";
import type { Key } from "@/lib/i18n";
import { useT } from "@/components/i18n";
import { Code, DocHead, DocShell, Toc, useFlyIn } from "./ui";

// The tools in mcp/tools.ts, in the same order. cost: what calling it spends.
const TOOLS: { name: string; cost: "free" | "paid" | "fill" }[] = [
  { name: "list_gpus", cost: "free" },
  { name: "estimate_job", cost: "free" },
  { name: "get_account", cost: "free" },
  { name: "rent_gpu", cost: "paid" },
  { name: "check_machine", cost: "free" },
  { name: "stop_machine", cost: "free" },
  { name: "place_limit_order", cost: "fill" },
  { name: "list_orders", cost: "free" },
  { name: "cancel_order", cost: "free" },
  { name: "extend_limit", cost: "free" },
];
const COST_KEY: Record<"free" | "paid" | "fill", Key> = { free: "agents.cost.free", paid: "agents.cost.paid", fill: "agents.cost.onFill" };

const STEPS: Key[] = ["agents.example.s1", "agents.example.s2", "agents.example.s3", "agents.example.s4", "agents.example.s5", "agents.example.s6"];

export function AgentsPage({ site, github }: { site: string; github: string }) {
  const t = useT();
  const ref = useFlyIn();
  const repo = github.replace(/\/+$/, "");
  const block = (url: string) =>
    JSON.stringify(
      { mcpServers: { warp: { command: "npx", args: ["tsx", "/path/to/warp/mcp/server.ts"], env: { WARP_URL: url, WARP_API_KEY: "warp_..." } } } },
      null,
      2,
    );
  return (
    <DocShell>
      <DocHead kicker={t("agents.kicker")} title={t("agents.title")} sub={t("agents.sub")} />
      <div className="dc-layout" ref={ref}>
        <Toc
          items={[
            { id: "key", label: t("agents.key.title") },
            { id: "tools", label: t("agents.tools.title") },
            { id: "run", label: t("agents.stdio.title") },
            { id: "claude", label: t("agents.config.title") },
            { id: "example", label: t("agents.example.title") },
          ]}
        />
        <div className="dc-main">
          <section id="key" className="dc-sec panel dc-fly" aria-labelledby="key-h">
            <h2 id="key-h">{t("agents.key.title")}</h2>
            <p className="dc-muted">{t("agents.key.body")}</p>
            <div className="dc-actions">
              <Link href="/account" className="btn btn-p">{t("agents.key.cta")}</Link>
            </div>
          </section>

          <section id="tools" className="dc-sec panel dc-fly" aria-labelledby="tools-h">
            <h2 id="tools-h">{t("agents.tools.title")}</h2>
            <p className="dc-muted">{t("agents.tools.sub")}</p>
            <div className="dc-table-wrap">
              <table className="dc-table">
                <thead>
                  <tr>
                    <th scope="col">{t("agents.col.tool")}</th>
                    <th scope="col">{t("agents.col.what")}</th>
                    <th scope="col">{t("agents.col.cost")}</th>
                  </tr>
                </thead>
                <tbody>
                  {TOOLS.map((tool) => (
                    <tr key={tool.name}>
                      <td className="dc-path">{tool.name}</td>
                      <td data-k={t("agents.col.what")}>{t(`agents.t.${tool.name}` as Key)}</td>
                      <td data-k={t("agents.col.cost")}><span className={`dc-cost ${tool.cost}`}>{t(COST_KEY[tool.cost])}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="run" className="dc-sec panel dc-fly" aria-labelledby="run-h">
            <h2 id="run-h">{t("agents.stdio.title")}</h2>
            <p className="dc-muted">{t("agents.stdio.body")}</p>
            <Code code={`git clone ${repo}.git warp\ncd warp && npm install\nWARP_URL=${site} WARP_API_KEY=warp_... npx tsx mcp/server.ts`} />
            <h3 style={{ marginTop: 24 }}>{t("agents.remote.title")}</h3>
            <p className="dc-muted">{t("agents.remote.body")}</p>
            <Code code={`POST ${site}/api/mcp\nAuthorization: Bearer warp_...\ncontent-type: application/json\naccept: application/json, text/event-stream`} lang="http" />
          </section>

          <section id="claude" className="dc-sec panel dc-fly" aria-labelledby="claude-h">
            <h2 id="claude-h">{t("agents.config.title")}</h2>
            <p className="dc-muted">{t("agents.config.codeCmd")}</p>
            <Code code={`claude mcp add warp --env WARP_URL=${site} --env WARP_API_KEY=warp_... -- npx tsx /path/to/warp/mcp/server.ts`} />
            <p className="dc-muted" style={{ marginTop: 18 }}>{t("agents.config.codeRemote")}</p>
            <Code code={`claude mcp add --transport http warp ${site}/api/mcp --header "Authorization: Bearer warp_..."`} />
            <p className="dc-muted" style={{ marginTop: 18 }}>{t("agents.config.codeFile")}</p>
            <Code code={block(site)} lang="json" label=".mcp.json" />
            <p className="dc-muted" style={{ marginTop: 18 }}>{t("agents.config.desktop")}</p>
            <Code code={block(site)} lang="json" label="claude_desktop_config.json" />
            <p className="notice dc-note">{t("agents.config.path")}</p>
          </section>

          <section id="example" className="dc-sec panel dc-fly" aria-labelledby="example-h">
            <h2 id="example-h">{t("agents.example.title")}</h2>
            <p className="dc-muted">{t("agents.example.sub")}</p>
            <ol className="dc-flow">
              {STEPS.map((k) => (
                <li key={k}><p>{t(k)}</p></li>
              ))}
            </ol>
            <p className="dc-muted" style={{ marginTop: 24 }}>{t("agents.example.run")}</p>
            <Code code={`WARP_URL=${site} WARP_API_KEY=warp_... npx tsx examples/agent.ts`} />
            <div className="dc-actions">
              <a className="btn btn-q" href={`${repo}/blob/main/examples/agent.ts`} rel="noopener">{t("agents.example.source")}</a>
            </div>
          </section>
        </div>
      </div>
    </DocShell>
  );
}
