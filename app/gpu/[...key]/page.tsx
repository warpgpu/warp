import type { Metadata } from "next";
import { GpuDetail } from "@/components/market/GpuDetail";

type Props = { params: Promise<{ key: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { key } = await params;
  return { title: `${key.join("/")} GPU price and free count | Warp`, description: "Price history, free count, start record and job estimates for this GPU." };
}

export default async function Page({ params }: Props) {
  const { key } = await params;
  return <GpuDetail cardKey={key.map(decodeURIComponent).join("/")} />;
}
