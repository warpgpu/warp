import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";
import { config } from "@/lib/config";
import { isLang, type Lang } from "@/lib/i18n";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(config.siteUrl),
  title: "Warp: rent a GPU on Solana, billed by the second",
  description: "Rent a real GPU from your Solana wallet and pay for each second it runs. Top up with SOL or USDC.",
  openGraph: { title: "Warp", description: "Rent a real GPU from your Solana wallet and pay for each second it runs.", images: ["/og.png"] },
  twitter: { card: "summary_large_image", site: "@warpgpu" },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const c = (await cookies()).get("warp_lang")?.value;
  const lang: Lang = isLang(c) ? c : "en";
  return (
    <html lang={lang} className={archivo.variable}>
      <body>
        <Providers lang={lang}>
          <a href="#main" className="skip">Skip to content</a>
          <Nav />
          <div id="main">{children}</div>
          <Footer github={config.githubUrl} x={config.xUrl} treasury={config.treasury} warpMint={config.warpMint} />
        </Providers>
      </body>
    </html>
  );
}
