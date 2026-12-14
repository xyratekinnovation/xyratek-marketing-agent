import type { NextConfig } from "next";
// Validates environment variables at start-up and build time.
import "./src/env";

const nextConfig: NextConfig = {
  // The repo keeps its own AGENTS.md at the root; stop Next.js generating another one in apps/web.
  agentRules: false,
  // Workspace packages ship TypeScript source; let Next compile them.
  transpilePackages: ["@xyratek/sample-data", "@xyratek/api-client"],
  experimental: { agentUpgrade: false },
};

export default nextConfig;
