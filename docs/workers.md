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

It queues two `model-smoke-test` jobs, one per role:

- `fast` sends Claude Haiku a five-word prompt (well under a hundredth of a cent);
- `bulk` sends it to free Gemini, or to Claude Haiku when Gemini has no key or is out of quota.

The command prints each answer, which provider and model answered, and the cost. The calls appear in the `model_calls` table and, with Langfuse keys set, as traces in Langfuse.

A role whose providers have no key is refused ("No anthropic provider is configured"). That is expected, and the refusal is recorded too.

## Model gateway (packages/ai)

Every AI model call goes through `ModelGateway` (AGENTS.md rule 11). For each call it:

1. **Picks the model by role**, from `MODELS` in `packages/ai/src/gateway.ts`:

   | Role    | Use it for                                                                             | Models, in order                                         |
   | ------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------- |
   | `bulk`  | High-volume work on public data: website research, extraction, scoring, content drafts | Gemini 3.1 Flash-Lite (free tier), then Claude Haiku 5.5 |
   | `fast`  | Anything with personal data: reply handling, classification                            | Claude Haiku 5.5                                         |
   | `smart` | First-touch outreach drafts                                                            | Claude Sonnet 5.5                                        |
   | `best`  | Rare, hard reasoning                                                                   | Claude Opus 5.5                                          |

2. **Applies the data rule**: a call marked `dataClass: "personal"` never goes to a provider that may train on inputs (AGENTS.md rule 4). On the `bulk` role it skips free Gemini and goes straight to Claude; if no other model is configured, it is refused and nothing is sent.
3. **Falls back** when a model is busy, rate-limited, out of daily quota or returns a server error: the gateway records the failed attempt and tries the next model for the role, then skips the busy provider for a minute. A bad request (HTTP 4xx other than 429) is not retried on another model, because it would fail there too. Gemini calls are also paced to `GEMINI_MAX_RPM`; a call waits up to 20 seconds for a slot before falling back.
4. **Applies the budget**: once a workspace has spent `MODEL_MONTHLY_BUDGET_USD` this calendar month (UTC), further calls are refused until the 1st.
5. **Records the call** in `model_calls`: tokens, cost, latency, status (`ok`, `error`, `refused`), purpose, agent and job id. Prompts and outputs are never stored there. The app role can add records but not change or delete them.
6. **Traces the call** in Langfuse when keys are set. For personal-data calls only the model, usage and cost are sent, never the prompt or the output.

Prices live in `packages/ai/src/prices.ts`, with the date they were checked. A model without a price is refused, so costs are always counted. Free-tier Gemini calls are recorded with their tokens at $0.

### Choosing a role

Mark `dataClass` honestly: anything holding a person's name, email, phone number or message is `personal`. Use `bulk` for everything public and high-volume, so it runs free. Moving a role to a better model later (for example `bulk` to paid Gemini or Haiku through the Batch API once revenue comes in) is a change to `MODELS` or `GEMINI_TIER`, not to the callers.

## Setting up the keys

All are optional for local development. Without them, model calls are refused and recorded, and tracing is off.

- **Claude**: create a key at https://console.anthropic.com (Settings, API keys) with a company email, add a small prepaid credit, and set a monthly spend limit there too. Put it in `.env` as `ANTHROPIC_API_KEY`.
- **Gemini**: sign in at https://aistudio.google.com with the company Google account, choose "Get API key", and create a key in a new project. No card is needed for the free tier. Put it in `.env` as `GEMINI_API_KEY`. Open the project's rate-limit page in AI Studio and set `GEMINI_MAX_RPM` a little under the requests-per-minute it shows for Gemini 3.1 Flash-Lite.
- **Langfuse**: sign up at https://cloud.langfuse.com (the free Hobby plan is enough), create a project, then Settings, API keys. Put the two keys in `.env` as `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY`. Langfuse needs Node.js 22 or later.

On the server these go in the secrets store, never in the repo (AGENTS.md rule 3).
