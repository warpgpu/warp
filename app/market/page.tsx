import type { Metadata } from "next";
import { MarketPage } from "@/components/market/pages";

export const metadata: Metadata = {
  title: "GPU market: prices and free counts | Warp",
  description: "Every GPU you can rent on Warp, with price per second and per hour, free counts and start records.",
};

export default function Page() {
  return <MarketPage />;
}
