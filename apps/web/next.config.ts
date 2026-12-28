// Must stay first: loads the repo-root .env before src/env validates it.
import "./load-root-env";
import { resolve } from "node:path";
import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
// Validates environment variables at start-up and build time.
import { env } from "./src/env";

const nextConfig: NextConfig = {
  // The repo keeps its own AGENTS.md at the root; stop Next.js generating another one in apps/web.
  agentRules: false,
  // Workspace packages ship TypeScript source; let Next compile them.
  transpilePackages: ["@xyratek/sample-data", "@xyratek/api-client"],
  experimental: {
    agentUpgrade: false,
    // Lead imports send the file text (up to 4 MB) through a server action; the default is 1 MB.
    serverActions: { bodySizeLimit: "5mb" },
  },
  // A self-contained server in .next/standalone, for the Docker image (deploy/Dockerfile).
  output: "standalone",
  // The monorepo root, so the standalone build includes workspace packages.
  outputFileTracingRoot: resolve(process.cwd(), "../.."),
};

export default withSentryConfig(nextConfig, {
  org: env.SENTRY_ORG,
  project: env.SENTRY_PROJECT,
  authToken: env.SENTRY_AUTH_TOKEN,
  // Upload browser source maps only when a token is set (on the server build); never locally.
  sourcemaps: { disable: !env.SENTRY_AUTH_TOKEN },
  silent: true,
  telemetry: false,
});
