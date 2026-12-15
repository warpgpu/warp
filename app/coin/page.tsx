import type { Metadata } from "next";
import { CoinPage } from "@/components/market/PublicPages";
import { config } from "@/lib/config";

export const metadata: Metadata = { title: "$WARP | Warp", description: "Wallets that hold $WARP pay the Akash price plus 15% instead of 25%." };
// WARP_MINT is read per request so the address shows as soon as it is set.
export const dynamic = "force-dynamic";

export default function Page() {
  return <CoinPage mint={config.warpMint} minAtoms={config.holderMinAtoms.toString()} />;
}
