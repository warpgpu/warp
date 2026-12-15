import type { Metadata } from "next";
import { MachinesPage } from "@/components/machine/MachinesList";

export const metadata: Metadata = { title: "Your machines · Warp", robots: { index: false } };

export default function Page() {
  return <MachinesPage />;
}
