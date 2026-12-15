import type { Metadata } from "next";
import { LivePage } from "@/components/market/PublicPages";

export const metadata: Metadata = { title: "Live board | Warp", description: "Machines running on Warp now, GPU seconds billed and rentals so far. Real and dry runs apart." };

export default function Page() {
  return <LivePage />;
}
