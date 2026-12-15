import type { Metadata } from "next";
import { config } from "@/lib/config";
import { ChangelogPage } from "@/components/docs/ChangelogPage";
import { ENTRIES } from "./entries";

export const metadata: Metadata = { title: "Changelog | Warp", description: "What changed on Warp, with a link to the pull request for each change." };

export default function Page() {
  return <ChangelogPage entries={ENTRIES} github={config.githubUrl} />;
}
