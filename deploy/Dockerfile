# syntax=docker/dockerfile:1
# Production images for the web app, API and workers, built from the repo root:
#   docker build -f deploy/Dockerfile --target api .
# deploy/compose.yml builds all three on the server.

ARG NODE_VERSION=22

# ---------- build everything once ----------
FROM node:${NODE_VERSION}-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH \
    TURBO_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1 CI=1
RUN npm install --global pnpm@10.34.10
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile
# Baked into the browser bundle at build time (public values only).
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SENTRY_DSN
ARG NEXT_PUBLIC_SENTRY_ENVIRONMENT
RUN pnpm build
# Self-contained folders with only production dependencies.
RUN pnpm --filter @xyratek/api deploy --prod --legacy /out/api \
 && pnpm --filter @xyratek/workers deploy --prod --legacy /out/workers

# ---------- runtime base: small, non-root ----------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production
RUN apt-get update && apt-get install --yes --no-install-recommends tini && rm -rf /var/lib/apt/lists/*
WORKDIR /app
USER node
ENTRYPOINT ["/usr/bin/tini", "--"]

# ---------- API (also runs migrations: see deploy/compose.yml) ----------
FROM runtime AS api
COPY --from=build --chown=node:node /out/api ./
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "dist/main.js"]

# ---------- workers ----------
FROM runtime AS workers
COPY --from=build --chown=node:node /out/workers ./
CMD ["node", "--enable-source-maps", "dist/main.js"]

# ---------- web (Next.js standalone server) ----------
FROM runtime AS web
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
ENV PORT=3000 HOSTNAME=0.0.0.0
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
