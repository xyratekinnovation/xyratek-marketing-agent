# Xyratek Marketing Agent

AI marketing and business development platform for Xyratek Innovation.
Launch focus: D2C brands in India, the UAE and the UK, for 3D websites, 3D product configurators and e-commerce automation.

This repository currently holds the **mock frontend** (sample data only) and shared tooling. The API, workers and database are added during Phase 0 and Phase 1; see the roadmap doc: https://claude.ai/artifact/KwGRmXy63vXDNheQFfgdkc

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
pnpm dev            # start every app in dev mode (web on http://localhost:3000)
pnpm dev:all        # both of the above
pnpm db:migrate     # apply database migrations (after infra:up)
pnpm db:seed        # load the fictional sample workspace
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
├─ apps/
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
│     ├─ src/lib/types.ts     Domain types: the contract the API must satisfy
│     ├─ src/lib/mock-data.ts Deterministic, fictional sample data
│     └─ preview/             Single-file preview build (esbuild + hash-router shims)
└─ packages/                  (Phase 0) db, core, agents, integrations, ui, api-client
```

## Design tokens

Defined in `apps/web/src/app/globals.css`:

- Canvas `#eef1f4`, panels white, ink `#17202b`
- Teal `#0e7c7b` = actions and brand; amber `#b7791f` = needs a human
- One colour per offer: configurator teal, 3D website `#5b5bd6`, automation `#c2652a`
- Typeface: Manrope (self-hosted via @fontsource)

The **fit meter** (three bars: configurator, 3D website, automation) is the shared visual for lead fit across every screen.

## Moving from mock to real data (Phase 1)

1. Keep `src/lib/types.ts` as the shared contract; move it to `packages/core` and generate the API client from the NestJS OpenAPI spec.
2. Replace imports from `@/lib/mock-data` page by page with TanStack Query hooks against the API.
3. Move list filters into URL search params so views can be shared.
4. Replace the sign-in button with Better Auth (Google Workspace SSO + 2FA).

All brands, people and domains in the sample data are fictional (`*.example`).
