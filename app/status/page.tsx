import type { Metadata } from "next";
import { StatusPage } from "@/components/market/PublicPages";

export const metadata: Metadata = { title: "Status | Warp", description: "Launch mode, Akash price feed health, last billing and price times, and the treasury address." };

export default function Page() {
  return <StatusPage />;
}
