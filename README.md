# Xyratek Marketing Agent

AI marketing and business development platform for Xyratek Innovation.
Launch focus: D2C brands in India, the UAE and the UK, for 3D websites, 3D product configurators and e-commerce automation.

This repository holds the dashboard (mostly on sample data for now), the API, the database package and shared tooling. Background workers and the model gateway are in place; the agents follow in Phase 1; see the roadmap doc: https://claude.ai/artifact/KwGRmXy63vXDNheQFfgdkc

Rules for working on the code are in [AGENTS.md](AGENTS.md).

## Set up

Requires Node.js 20.9 or later (22 recommended, see `.nvmrc`) and pnpm 10. The repo pins the exact pnpm version; let Corepack install it:

```bash
corepack enable              # once per machine; uses the pnpm version pinned in package.json
pnpm install
cp .env.example .env         # then fill in values (PowerShell: Copy-Item .env.example .env)
```

## Everyday commands

```bash
pnpm infra:up       # start PostgreSQL + Valkey in Docker (see docs/local-setup.md)
pnpm dev            # web on http://localhost:3000, API on http://localhost:4000 (docs at /docs), workers
pnpm smoke          # tiny model calls through queue, worker and gateway (needs pnpm dev running)
pnpm dev:all        # both of the above
pnpm db:migrate     # apply database migrations (after infra:up)
pnpm db:seed        # load the fictional sample workspace
pnpm invite <email> admin --workspace xyratek-sample   # let someone sign in (docs/sign-in.md)
pnpm test           # run tests (database tests need infra:up)
pnpm check          # format check + lint + typecheck; run before every commit
pnpm format         # fix formatting
pnpm build          # production build of every app
```

Single-file clickable preview (hash routing, no server needed):

```bash
pnpm --filter web preview:build   # writes apps/web/preview/dist/index.html
```

## Layout

```text
xyratek-marketing-agent/
├─ infra/                    Docker Compose: PostgreSQL 17 + pgvector, Valkey (see docs/local-setup.md)
├─ packages/config/           Shared tsconfig, ESLint, Prettier, env validation (Zod)
├─ packages/db/               Drizzle schema, migrations, workspace isolation, seed (see docs/database.md)
├─ packages/ai/               Model gateway: data rules, budgets, cost records, Langfuse tracing
├─ packages/api-client/       Typed API client generated from the OpenAPI document
├─ packages/sample-data/      Fictional sample data shared by the web mock and the seed
├─ apps/
│  ├─ api/                    NestJS API: health, request ids, errors, /v1/services (see docs/api.md)
│  ├─ workers/                BullMQ workers: background jobs and model calls (see docs/workers.md)
│  └─ web/                    Next.js 16 dashboard (App Router, React 19, Tailwind CSS 4)
│     ├─ src/app/(app)/       Screens inside the app shell
│     │  ├─ page.tsx          Dashboard
│     │  ├─ review/           Review queue (approve, edit, reject AI drafts; keys A/E/R/J/K)
│     │  ├─ leads/            Lead explorer and Company 360 ([id])
│     │  ├─ campaigns/        Campaign list and 4-step builder (new/)
│     │  ├─ inbox/            Classified replies with suggested answers
│     │  ├─ pipeline/         Opportunities by stage
│     │  ├─ content/          Content studio
│     │  ├─ analytics/        Segments, costs, Performance agent suggestions
│     │  ├─ agents/           Agent console: runs, cost, budgets
│     │  ├─ services/         Services and ICPs
│     │  ├─ import/           CSV and data-provider import with dedupe preview
│     │  └─ settings/         Team and roles, mailboxes, country rules, do-not-contact, budgets, audit log
│     ├─ src/app/login/       Sign-in screen
│     ├─ src/components/      Shell, UI kit (ui.tsx), charts, Company 360 view
│     ├─ src/lib/api.ts       Server-side API reads, with a sample-data fallback
│     ├─ src/lib/mock-data.ts Re-exports @xyratek/sample-data for screens not yet on the API
│     └─ preview/             Single-file preview build (esbuild + hash-router shims)
├─ deploy/                    Production Docker images, server compose file, HTTPS, deploy script
└─ docs/                      Local setup, database, API, sign-in, workers, CI, deploy, office PC (go-live)
```

## Design tokens

Defined in `apps/web/src/app/globals.css`:

- Canvas `#eef1f4`, panels white, ink `#17202b`
- Teal `#0e7c7b` = actions and brand; amber `#b7791f` = needs a human
- One colour per offer: configurator teal, 3D website `#5b5bd6`, automation `#c2652a`
- Typeface: Manrope (self-hosted via @fontsource)

The **fit meter** (three bars: configurator, 3D website, automation) is the shared visual for lead fit across every screen.

## Moving from mock to real data (Phase 1)

1. Each screen moves to the API the way Services did in PR 5: an endpoint in `apps/api`, a regenerated `@xyratek/api-client`, a loader in `src/lib/api.ts`, and the screen split into a view that takes data as props.
2. Screens that need live updates use TanStack Query hooks against the same client.
3. Move list filters into URL search params so views can be shared.

All brands, people and domains in the sample data are fictional (`*.example`).
