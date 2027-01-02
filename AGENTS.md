# Working on this repository

Instructions for anyone, human or AI coding agent, changing this codebase.

## What this is

Xyratek's AI marketing and business development platform. It finds D2C brands in India, the UAE and the UK, researches and scores them, drafts outreach for people to approve, and tracks results. The plan, phases and decisions live in the roadmap doc linked from the README.

## Layout

- `apps/web`: Next.js 16 dashboard (App Router, React 19, Tailwind CSS 4).
- `packages/config`: shared TypeScript, ESLint, Prettier and environment-variable config.
- `infra`: Docker Compose for PostgreSQL 17 + pgvector and Valkey (Redis-compatible). Services bind to 127.0.0.1 only. See `docs/local-setup.md`.
- `packages/db`: Drizzle schema, SQL migrations (`packages/db/drizzle`), workspace isolation, seed data. See `docs/database.md`.
- `apps/api`: NestJS 12 API (ESM, compiled with tsc). Health checks, request ids, standard errors, Swagger. See `docs/api.md`.
- `packages/api-client`: typed client generated from the API's OpenAPI document. Regenerate and commit it with every endpoint change.
- `packages/sample-data`: the fictional sample data and its types, shared by the web mock and the seed.
- `apps/workers`: background jobs on BullMQ (Valkey). See `docs/workers.md`; sending and its Google setup in `docs/sending.md`.
- `packages/ai`: the model gateway. Every AI model call goes through it.
- `deploy`: production Docker images, the server's Compose file, Caddy (HTTPS) and the deploy script. See `docs/deploy.md`.
- `deploy/office`: running everything on the office PC (Windows, Docker Desktop): setup, update, start, encrypted nightly backups, restore, status. See `docs/office-pc.md`.

## Rules

1. **Run `pnpm check` before every commit.** It runs the format check, lint and typecheck across the repo. CI runs it again, plus the build and all tests, on every pull request; `main` only takes green pull requests (see `docs/ci.md`).
2. **Every environment variable** is declared in that app's `src/env.ts` (validated with Zod at start-up) and documented in the root `.env.example`. Never read `process.env` anywhere else.
3. **Never commit secrets.** `.env` is git-ignored; keys live in the server's secrets store.
4. **No personal data to free-tier AI.** Prospect names, emails and phone numbers only go to models whose terms do not use inputs for training (Claude API). Gemini's free tier is for public page text and content drafts only. The model gateway enforces this: mark every call's `dataClass` honestly, and use the `bulk` role for high-volume public work so it runs on the free tier.
5. **Nothing reaches a prospect without a person's approval,** and nothing bypasses the compliance gate (Phase 2).
6. **Small pull requests,** one roadmap item each, with a description of what changed and how it was checked.
7. **All workspace data goes through `withWorkspace()`** from `@xyratek/db`. It switches to the `xyratek_app` role so row-level security keeps each workspace's data separate. Never query workspace tables on the owner connection in app code.
8. **Schema changes are migrations.** Edit `packages/db/src/schema`, run `pnpm db:generate`, review the SQL, commit both. Never edit a migration that has been merged.
9. **Sample data** (`packages/sample-data`) is fictional. Real brands and people never go into the repo.
10. **Packages that Node runs directly use `.js` in relative imports** (`packages/db`, `packages/ai`, `apps/api`, `apps/workers`), because they are native ES modules. Packages that only Next.js and tsx load as source (`packages/sample-data`, `packages/api-client`) import other files as types only.
11. **Every AI model call goes through `ModelGateway`** from `@xyratek/ai`, never a provider SDK directly. The gateway applies the data rules, the monthly budget, the cost record and tracing. New models need a price in `packages/ai/src/prices.ts`.
12. **Errors go to Sentry through the shared scrubbing** in `@xyratek/config/sentry`. Never log or report prompts, message bodies, or a person's details; Sentry gets errors only, never performance traces with payloads.
13. **Every `/v1` route sits behind `AuthGuard`,** and anything that changes data names its roles with `@Roles(...)`. Viewers never see contact details unmasked (`maskEmail` from `@xyratek/db`). Sign-in tables (`sessions`, `accounts`, `verifications`) are read only by the auth server and the `app_*` functions in migration 0003. See `docs/sign-in.md`.
14. **Every page explains itself.** Each page's guide (purpose, steps, AI used, common problems, live or sample) lives in `apps/web/src/lib/guides.ts`; routines in `lib/handbook.ts`, words in `lib/glossary.ts`. When a PR changes a page or builds an AI task, update its guide in the same PR: drop "Not built yet" (`plannedIn`) and set `data: "live"` once real data shows. Model names come from `@xyratek/ai/catalog`, never typed by hand. Write for teammates who are not technical.
15. **Nothing is sent except by the sender, after `checkGate()`.** The one exception is the test email a mailbox sends to its own address from Settings › Mailboxes (never to anyone else). Never send email from anywhere else, never skip or loosen the gate, and never store a mailbox token unencrypted (`encryptSecret` with `MAILBOX_TOKEN_KEY`). See `docs/sending.md`.
