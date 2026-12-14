# Workers and the model gateway

## Workers (apps/workers)

Background jobs run on [BullMQ](https://docs.bullmq.io) with Valkey (from `pnpm infra:up`) as the queue store. `pnpm dev` starts a worker process next to the web app and the API.

- **Queues** and job types are listed in `apps/workers/src/queues.ts`. Today there is one queue, `system`, with one job, `model-smoke-test`.
- **Retries**: jobs try 3 times with exponential backoff (5 s, 10 s, 20 s). A model call the gateway refuses (budget spent, personal data to a training provider, no API key) is not retried, because retrying cannot change the answer.
- **Clean-up**: finished jobs are kept 7 days, failed jobs 30 days.
- **Keys** in Valkey start with `xyratek:`.
- **Shutdown**: on SIGTERM the worker finishes running jobs, sends waiting traces, then exits.

### Check the whole path

With `pnpm dev` running, in a second terminal:

```bash
pnpm smoke
```

It queues one `model-smoke-test` job. The worker sends Claude Haiku a five-word prompt through the gateway, and the command prints the answer and its cost (well under a hundredth of a cent). The call appears in the `model_calls` table and, with Langfuse keys set, as a trace in Langfuse.

Without `ANTHROPIC_API_KEY` the call is refused with "No anthropic provider is configured". That is expected, and the refusal is recorded too.

## Model gateway (packages/ai)

Every AI model call goes through `ModelGateway` (AGENTS.md rule 11). For each call it:

1. **Picks the model by role**: `fast` (Claude Haiku 5.5), `smart` (Sonnet 5.5) or `best` (Opus 5.5). Change the mapping in `MODELS` in `packages/ai/src/gateway.ts`.
2. **Applies the data rule**: a call marked `dataClass: "personal"` is refused for any provider that may train on inputs (AGENTS.md rule 4). Nothing is sent.
3. **Applies the budget**: once a workspace has spent `MODEL_MONTHLY_BUDGET_USD` this calendar month (UTC), further calls are refused until the 1st.
4. **Records the call** in `model_calls`: tokens, cost, latency, status (`ok`, `error`, `refused`), purpose, agent and job id. Prompts and outputs are never stored there. The app role can add records but not change or delete them.
5. **Traces the call** in Langfuse when keys are set. For personal-data calls only the model, usage and cost are sent, never the prompt or the output.

Prices live in `packages/ai/src/prices.ts`, with the date they were checked. A model without a price is refused, so costs are always counted.

## Setting up the keys

Both are optional for local development. Without them, model calls are refused and recorded, and tracing is off.

- **Claude**: create a key at https://console.anthropic.com (Settings, API keys) with a company email, add a small prepaid credit, and set a monthly spend limit there too. Put it in `.env` as `ANTHROPIC_API_KEY`.
- **Langfuse**: sign up at https://cloud.langfuse.com (the free Hobby plan is enough), create a project, then Settings, API keys. Put the two keys in `.env` as `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY`. Langfuse needs Node.js 22 or later.

On the server these go in the secrets store, never in the repo (AGENTS.md rule 3).
