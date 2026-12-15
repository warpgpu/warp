import type { Metadata } from "next";
import { DryPage } from "@/components/machine/DryPage";

export const metadata: Metadata = { title: "Dry run · Warp", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DryPage id={id} />;
}
