import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  // The deploy builds into its own folder so a running dev server is not disturbed.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["@akashnetwork/chain-sdk", "@cosmjs/amino", "@cosmjs/proto-signing", "postgres"],
  poweredByHeader: false,
  // The home folder has its own lockfile; keep the build rooted here.
  outputFileTracingRoot: process.cwd(),
};

export default config;
