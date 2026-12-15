import type { Metadata } from "next";
import { Suspense } from "react";
import { Compare } from "@/components/market/Compare";

export const metadata: Metadata = { title: "Compare GPUs | Warp", description: "Put 2 to 4 GPUs side by side: price, memory, free count, start record and job cost." };

export default function Page() {
  return <Suspense><Compare /></Suspense>;
}
