import type { Metadata } from "next";
import { config } from "@/lib/config";
import { AgentsPage } from "@/components/docs/AgentsPage";

export const metadata: Metadata = {
  title: "Agents | Warp",
  description: "The Warp MCP server: 10 tools that let an agent rent, check and stop a GPU with your API key. Setup for Claude Code and Claude Desktop.",
};

export default function Page() {
  return <AgentsPage site={config.siteUrl} github={config.githubUrl} />;
}
