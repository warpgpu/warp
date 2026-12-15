import type { Metadata } from "next";
import { MachinePage } from "@/components/machine/MachinePage";

export const metadata: Metadata = { title: "Machine · Warp", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MachinePage id={id} />;
}
