import type { Metadata } from "next";
import { OrdersPage } from "@/components/account/OrdersPage";

export const metadata: Metadata = { title: "Orders and alerts · Warp", robots: { index: false } };

export default function Page() {
  return <OrdersPage />;
}
