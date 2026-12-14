# API (apps/api)

NestJS 12 app that serves the dashboard now and the agents later. It compiles with `tsc` (NestJS needs decorator metadata) and runs as native ES modules.

## Run it

```bash
pnpm infra:up && pnpm db:migrate && pnpm db:seed   # once, or after infra:reset
pnpm dev                                           # API on http://localhost:4000, web on http://localhost:3000
```

- Interactive docs: http://localhost:4000/docs (development only)
- Liveness: `GET /health`. Readiness (database answers): `GET /health/ready`

To see real data on the Services screen, set `NEXT_PUBLIC_API_URL=http://localhost:4000` in `.env`. Without it, or when the API is down, the screen shows sample data and says so.

## Conventions

- **Routes** are versioned: `/v1/...`. Health routes are not.
- **Errors** always have the shape `{ "error": { "code", "message", "requestId" } }`. Unexpected errors are logged in full; the client only gets a generic message.
- **Request ids**: every response carries `x-request-id`. An incoming one from the proxy is kept if it is well formed. The id is in every log line for that request.
- **Logs** are JSON (pino); `pnpm dev` pretty-prints them. Authorization headers and cookies are redacted.
- **Workspace data** goes through `withWorkspace()` (AGENTS.md rule 7). Controllers get the workspace from `@WorkspaceId()` behind `WorkspaceGuard`.

## Workspaces before sign-in

Sign-in arrives in roadmap PR 8. Until then `WorkspaceGuard`:

- in development and test, uses `DEV_WORKSPACE_ID`, or the seeded sample workspace (`SAMPLE_WORKSPACE_ID` from `@xyratek/db`) if unset;
- in production, refuses every workspace route with 401, so nothing is exposed before auth exists.

If your local database was seeded before this change, the sample workspace has a random id: run `pnpm infra:reset`, `pnpm infra:up`, `pnpm db:migrate` and `pnpm db:seed` to recreate it.

## Typed client (packages/api-client)

The web app calls the API through `@xyratek/api-client`, whose types are generated from the API's OpenAPI document. After adding or changing an endpoint:

```bash
pnpm --filter @xyratek/api-client generate   # builds the API, writes openapi.json and src/schema.d.ts
```

Commit both generated files with the endpoint change, so the dashboard and the API never drift apart.

## Tests

`pnpm test` runs the end-to-end tests in `apps/api/test` against the real app and the database in `.env` (migrated and seeded). Tests run through SWC because it keeps decorator metadata.
