// Settings, read from the environment once. Every value has a safe default
// except the ones that move money, which must be set on purpose.

export type LaunchMode = "off" | "dry" | "live";

const env = (k: string, d = "") => (process.env[k] ?? d).trim();

export const config = {
  mode: (["off", "dry", "live"].includes(env("LAUNCH_MODE")) ? env("LAUNCH_MODE") : "dry") as LaunchMode,
  siteUrl: env("SITE_URL", "http://localhost:3210"),
  solanaRpc: env("SOLANA_RPC", "https://api.mainnet-beta.solana.com"),
  treasury: env("TREASURY_WALLET"), // receives top-ups; the server never holds its key
  usdcMint: env("USDC_MINT", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"),
  warpMint: env("WARP_MINT"), // empty until the coin launches
  holderMinAtoms: BigInt(env("WARP_HOLDER_MIN_ATOMS", "1") || "1"),
  minTopupUsd: Number(env("MIN_TOPUP_USD", "1")),
  maxTopupUsd: Number(env("MAX_TOPUP_USD", "500")),
  dryGrantUsd: Number(env("DRY_GRANT_USD", "5")),
  maxLivePerWallet: Number(env("MAX_LIVE_PER_WALLET", "3")),
  sweepSecret: env("SWEEP_SECRET"),
  githubUrl: env("GITHUB_URL", "https://github.com/warpgpu/warp"),
  xUrl: env("X_URL", "https://x.com/warpgpu"),
};

export function siteHost(): string {
  return new URL(config.siteUrl).host;
}
