import type { Metadata } from "next";
import { AccountPage } from "@/components/account/AccountView";

export const metadata: Metadata = { title: "Your account · Warp", robots: { index: false } };

export default function Page() {
  return <AccountPage />;
}
