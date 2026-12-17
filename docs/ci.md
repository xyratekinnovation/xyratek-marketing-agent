# Continuous integration

Every pull request and every push to `main` runs `.github/workflows/ci.yml` on GitHub Actions (free for this repository). Results show on the pull request as two checks.

| Check      | What it runs                                                                                                                                                                 | Fails when                                                                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Checks** | `pnpm check` (format, lint, typecheck), then `pnpm build`                                                                                                                    | Code is unformatted, lint or type errors, or any app fails to build                                                                                |
| **Tests**  | Starts PostgreSQL 17 + pgvector and Valkey (the same images as `infra/`), then: migrations, a schema-drift check, the seed twice, `pnpm test`, and an API-client drift check | Any test fails; the schema changed without a migration; the seed is not idempotent; an endpoint changed without regenerating `packages/api-client` |

The tests use throwaway database credentials inside the CI run. No real keys are needed: model calls in tests use stand-ins, so CI never spends money or sends data anywhere.

A newer push to the same branch cancels the older run.

## Protect `main` (one-time, needs a repository admin)

So that nothing merges with red checks:

1. On GitHub, open the repository, then **Settings**, **Rules**, **Rulesets**, **New ruleset**, **New branch ruleset**.
2. Name it `main`, set **Enforcement status** to **Active**.
3. Under **Targets**, **Add target**, **Include default branch**.
4. Tick **Restrict deletions**, **Block force pushes**, **Require a pull request before merging**, and **Require status checks to pass**.
5. Under status checks, **Add checks** and add three separate checks, each picked from the list (they appear after CI has run once on a pull request): **Checks**, **Tests** and **Docker images**. Each must match a job name exactly; a typed name such as "Checks and Tests" never reports and blocks every merge.
6. **Create**.

## When CI fails

- **Checks**: run `pnpm check` locally; `pnpm format` fixes formatting.
- **Tests, "schema changed without a migration"**: run `pnpm db:generate`, review the SQL, commit it.
- **Tests, "typed client was not regenerated"**: run `pnpm --filter @xyratek/api-client generate` (with the database up) and commit `packages/api-client`.
- Anything else: open the failed step's log on the pull request's **Checks** tab.
