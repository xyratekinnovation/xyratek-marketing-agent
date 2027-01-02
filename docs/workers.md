# Workers and the model gateway

## Workers (apps/workers)

Background jobs run on [BullMQ](https://docs.bullmq.io) with Valkey (from `pnpm infra:up`) as the queue store. `pnpm dev` starts a worker process next to the web app and the API.

- **Queues** and job types are listed in `apps/workers/src/queues.ts`: `system` (`model-smoke-test`), `crawl` (`crawl-sweep`, `crawl-company`) and `agents` (`research-sweep`, `research-company`, `score-sweep`, `score-company`, `plan-sweep`, `plan-campaign`, `draft-sweep`, `draft-message`).
- **Retries**: jobs try 3 times with exponential backoff (5 s, 10 s, 20 s). A model call the gateway refuses (budget spent, personal data to a training provider, no API key) is not retried, because retrying cannot change the answer.
- **Clean-up**: finished jobs are kept 7 days, failed jobs 30 days.
- **Keys** in Valkey start with `xyratek:`.
- **Shutdown**: on SIGTERM the worker finishes running jobs, sends waiting traces, then exits.

### The store crawler (`crawl` queue)

The crawler reads each brand's public website and fills in the facts the ideal-customer rules check: store platform, number of products, variants per product, typical product price and currency, marketplace links, WhatsApp, cash on delivery, and whether a 3D or AR viewer is already there. It is plain rules, no AI and no cost.

- **When:** `crawl-sweep` runs every 5 minutes and queues up to `CRAWL_PER_SWEEP` brands: first those someone pressed **Check website now** on (Company 360), then brands never read, then brands not read for `CRAWL_REFRESH_DAYS`. Brands on the do-not-contact list and sample brands are skipped. A brand already waiting is not queued twice.
- **What it reads:** `robots.txt`, the home page, one product page, and the store's public product list when there is one (Shopify `/products.json`, WooCommerce Store API), at most two pages of it. A second between requests, at most 6 brands a minute.
- **Manners:** it identifies itself as `XyratekBot`, respects `robots.txt` (a site that asks bots to stay away is left alone and marked so), waits at most 15 seconds and reads at most 2 MB per request.
- **Safety:** only `http`/`https` on ports 80 and 443, and only public addresses. A domain that points at a private or internal address is refused at connect time, so imported domains cannot be used to reach the server's own network.
- **What it keeps:** facts on the company, and signals with `origin = "crawler"` linking to the page they came from. A new crawl replaces the crawler's own signals and leaves research and manual ones alone. Page text is never stored. Each crawl is in the audit log as `company.crawled` (status and number of signals).
- **Typical order value** is the median product price until real order data exists.
- `CRAWL_ENABLED=false` stops it, for example on a laptop.

The detection rules are in `apps/workers/src/crawler/detect.ts` and have unit tests; add a platform or marketplace there.

### The research agent (`agents` queue)

After a successful website check, the research agent reads the brand's home page, its "about" page and one product page (same manners as the crawler), removes email addresses and phone numbers, and asks the `bulk` model (free Gemini) for a short summary, a category and up to six findings. Every finding must cite one of the pages it was given; findings that cite anything else are dropped, as are services that do not exist. The summary goes on the company with the model's name, findings become signals with `origin = "research"` (replacing earlier research signals), and Discovered leads become Researched.

- **When:** `research-sweep` runs every 10 minutes and queues up to `RESEARCH_PER_SWEEP` brands whose website was read successfully and not researched since. A new website check therefore leads to new research.
- **Only with an AI key:** without `GEMINI_API_KEY` (or `ANTHROPIC_API_KEY`) the agent stays off. A refusal (no key, budget spent) is recorded on the brand as `refused` and the earlier research is kept.
- **Data:** public page text only, marked `dataClass: "public"`, with emails and phone numbers removed before the call (AGENTS.md rule 4). The prompt also tells the model never to output people's details, and the output is redacted again.
- One brand at a time, so the free Gemini rate holds; the gateway also paces calls to `GEMINI_MAX_RPM`. Each run is audited as `company.researched` with counts, never text.

The prompt and the check on the answer are in `apps/workers/src/research/prompt.ts`.

### Lead scoring (`agents` queue)

Each brand is scored 0 to 100 for every active lead offer, with reasons, and its leads get a tier and a recommended offer.

- **Rules first.** For each offer the brand is checked against every active ICP (`matchIcp`), and the best match counts. The rules set a ceiling: two or more broken rules cap the score at 15, one at 35; an offer with no ICP is capped at 40. Unknown facts never count against a brand, but lower the rules-only score a little.
- **AI within the rules.** With an AI key, the `bulk` model (free Gemini, `dataClass: "public"`: research summary, website facts, findings and the rules, never contacts) proposes a score and two or three reasons per offer; the ceiling still applies, and a broken rule is always listed first. An offer the AI leaves out, an unreadable answer or a refused call falls back to the rules-only score. Without an AI key, scoring runs on the rules alone, so it works at zero cost.
- **Tiers:** best score 75+ is A, 55+ is B, else C. Leads not yet past Qualified move to Qualified for A and B, and back to Researched for C. Leads further on (drafted, in sequence…) keep their status. A lead without an ICP gets the one its best offer matched.
- **When:** `score-sweep` runs every 10 minutes and queues up to `SCORE_PER_SWEEP` brands whose latest score is older than their website check, their research, or the last edit to Services and ICPs. So editing a rule rescores every brand within the hour. With AI on, a brand waits for its research before its first score.
- Scores are versioned and never overwritten (`lead_scores.model_version`, e.g. `rules-v1+gemini-3.1-flash-lite`), so runs can be compared. Each scoring is audited as `lead.scored` with the best offer, score, tier and version.

The rules and the ceiling are in `apps/workers/src/scoring/rules.ts`; the prompt and the check in `scoring/prompt.ts`.

### The campaign strategist (`agents` queue)

When someone creates a draft campaign, refreshes its audience or presses **Ask again**, the campaign is marked as waiting for a plan. `plan-sweep` runs every minute and queues each waiting draft once.

- **The audience is chosen by code, not AI.** `selectAudience()` in `packages/db/src/audience.ts` takes brands scored for the campaign's offer, in its countries, tiers and categories, that fit its ICP (when one is set), best score first, up to 500. It leaves out, and counts, brands on the do-not-contact list, brands already talking to us, brands planned in another open campaign, and brands with no contact we may email (no email, an invalid one, a suppressed one, or a UK sole trader without consent). The API uses the same function for the preview count, so the number a person sees is the list that gets planned.
- **The strategist plans within it.** With an AI key, the `bulk` model (free Gemini, `dataClass: "public"`) gets the offer, its pitch and proof points, the ICP rules in words, the audience in numbers and the top 25 brands' public facts (name, country, category, platform, fit and reason, research summary), referred to as B1…B25. It answers with a summary, a suggested sequence, one angle per brand and warnings. Steps that break the sequence rules (`checkSteps()`: first step an email on day 0, at least 2 days apart, within 30 days, at most one LinkedIn task) are replaced by the default steps; angles for brands it was not given are dropped; emails and phone numbers are removed from everything.
- **Without AI** (or when the answer is unreadable or refused) the plan uses fixed rules: the audience in words, the default sequence for the offer, and for each brand its strongest score reason, or failing that its newest finding for the offer.
- **It never changes the campaign itself.** The suggested sequence waits on the campaign page until a person chooses **Use this sequence**. Angles are saved per brand for the drafting agent (PR 20).
- Each plan is audited as `campaign.planned` with counts and the model, never text. Plans are versioned as `rules-v1` or `rules-v1+<model>`.

The prompt and the check are in `apps/workers/src/strategist/plan.ts`; the default sequences and `checkSteps()` in `packages/db/src/campaign-steps.ts`.

### The drafting agent (`agents` queue)

When someone presses **Write first emails** on a campaign, `draft-sweep` (every 2 minutes) keeps about two days of first emails drafted: twice the campaign's daily limit waiting in Drafted or Approved, taking the next brands in contact order, up to `DRAFT_PER_SWEEP` per campaign per sweep. `draft-message` writes one. The same sweep drafts follow-ups about a day before they are due, once the earlier emails have gone out (see `docs/sending.md`, "Follow-up emails").

- **Who it goes to is chosen by code.** `pickContact()` in `packages/db/src/drafts.ts` takes someone we may email (a usable, unsuppressed email and a lawful basis), founders and owners first, then heads of marketing or e-commerce, then managers, verified emails first. A brand with nobody gets a `skipped` message that says why.
- **The AI writes a template, never a letter to a person.** With an AI key, the `bulk` model (free Gemini, `dataClass: "public"`) gets the brand's name, category, platform, research summary and up to 8 findings (as F1…F8), the strategist's angle, the offer's pitch and proof points, and the step's goal. It writes the subject and body with `{first_name}` and `{brand}` and lists the findings it used. It is never told the reader's name, title or email (AGENTS.md rule 4).
- **Checks.** A draft is set aside, and the plain template used instead, when it uses an unknown placeholder, includes a link, email or phone number, cites none of the findings, or uses a number that is in none of the facts it was given. Smaller things become warnings for the reviewer: length, a missing "Hi {first_name}", words spam filters dislike, an exclamation mark in the subject.
- **The template** (also used without an AI key) opens with the brand's best product finding (never a gap such as "No 3D viewer"), says what the offer does in one sentence, and asks one question. Every claim in it is a finding with a page behind it.
- **Filled in by code.** `fillTemplate()` puts in the first name (titles such as Dr or Shri skipped; mailbox words such as "info" become "there"), the brand and the sender (the campaign's creator, or "The Xyratek team"), and `EMAIL_FOOTER` adds the sign-off and the opt-out line. Both the template and the filled email are stored, with the findings cited.
- The lead moves to Drafted. Each draft is audited as `message.drafted` with the model and counts, never text. Nothing is sent: drafts wait for the review queue (PR 21).

The prompt, the checks and the template are in `apps/workers/src/drafting/draft.ts`.

### The sender (`sending` queue)

`send-sweep` runs every minute and sends at most one approved email per connected mailbox, after `checkGate()` passes it, a few minutes apart, within the daily limits. It is off unless `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` and `MAILBOX_TOKEN_KEY` are set. `inbox-sweep` (every 5 minutes, same queue) reads replies, bounces and opt-outs in our threads and sorts them by fixed rules. Details, and the Google setup, are in `docs/sending.md`.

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
