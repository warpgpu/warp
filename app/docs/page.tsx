import type { Metadata } from "next";
import { config } from "@/lib/config";
import { DocsPage } from "@/components/docs/DocsPage";

export const metadata: Metadata = {
  title: "Docs | Warp",
  description: "How Warp bills a GPU by the second, the REST API with every route and a curl example, and the server settings.",
};

export default function Page() {
  return (
    <DocsPage
      site={config.siteUrl}
      mode={config.mode}
      minTopupUsd={config.minTopupUsd}
      maxTopupUsd={config.maxTopupUsd}
      dryGrantUsd={config.dryGrantUsd}
      maxLivePerWallet={config.maxLivePerWallet}
    />
  );
}
