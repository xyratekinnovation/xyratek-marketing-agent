# Xyratek Marketing Agent

AI marketing and business development platform for Xyratek Innovation.
Launch focus: D2C brands in India, the UAE and the UK, for 3D websites, 3D product configurators and e-commerce automation.

This repository currently holds the **mock frontend** (sample data only). The API, workers and database are added in Phase 0 and Phase 1; see the architecture and roadmap doc.

## Run it

Requires Node.js 20.9+ and pnpm 10.

```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm build        # production build of apps/web
```

Single-file clickable preview (hash routing, no server needed):

```bash
pnpm --filter web preview:build   # writes apps/web/preview/dist/index.html
```

## Layout

```text
growth-engine/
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
└─ packages/                  (Phase 0) db, core, agents, integrations, ui, api-client, config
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
