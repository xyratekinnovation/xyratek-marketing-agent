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
- **Workspace data** goes through `withWorkspace()` (AGENTS.md rule 7), with the workspace from `@CurrentCaller()`.

## Sign-in and workspaces

Every `/v1` route uses `AuthGuard`: the caller must send a session (from the web app's sign-in) as `Authorization: Bearer <token>` or the session cookie, and be a member of the workspace (the `x-workspace-id` header, or their first). Admin-only routes add `@Roles("admin")`. Controllers read the caller with `@CurrentCaller()`: user, workspace and role. See `docs/sign-in.md`.

Endpoints so far: `GET /v1/me`, the services, ICP, leads, company and import endpoints below, and the team endpoints under `/v1/team` (list; invite, withdraw, change role, remove: admins only).

## Services and ideal customer profiles (ICPs)

What we sell and who to sell it to. Everyone in the workspace can read them; admins and growth managers change them.

| Endpoint                     | Who                   | What                                                   |
| ---------------------------- | --------------------- | ------------------------------------------------------ |
| `GET /v1/services`           | everyone              | All services with their ICPs, lead offers first        |
| `POST /v1/services`          | admin, growth manager | Add a service                                          |
| `PATCH /v1/services/:id`     | admin, growth manager | Change a service (switch it off with `active: false`)  |
| `POST /v1/services/:id/icps` | admin, growth manager | Add an ICP to a service                                |
| `PATCH /v1/icps/:id`         | admin, growth manager | Change an ICP; `rules` replaces the rules as a whole   |
| `POST /v1/icps/preview`      | everyone              | How many companies fit some rules, without saving them |

Nothing is deleted: services and ICPs are switched off, so past leads keep their history. Rules are checked strictly (an unknown rule name is a 400, not a rule that silently does nothing), and empty lists are dropped. Every change writes an audit entry naming who changed which fields; pitches, proof and notes are never copied into the log.

**How agents use them.** `loadTargeting(db, workspaceId)` from `@xyratek/db` returns the active lead offers with their active ICPs. `matchIcp(rules, company)` says whether a company fits, which rules it breaks, and which could not be checked yet because the fact is unknown (unknown facts never count against a brand; research fills them in). Rules such as `requiredSignals`, `exclude` and `targetRoles` are guidance for the research and drafting agents and do not filter. The rule types are `IcpRules` in `packages/db/src/schema/offer.ts`; they are stored as JSON, so a new rule type needs no migration.

## Leads and companies

| Endpoint                 | Who                   | What                                                                                                                                                 |
| ------------------------ | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/leads`          | everyone              | Leads with their latest fit per offer. Filters `country`, `offer`, `tier`, `status`, `q`; `sort` fit, newest or name; `limit` (max 500) and `offset` |
| `GET /v1/companies/:id`  | everyone              | One brand: facts, leads with latest scores and reasons, people, signals, timeline                                                                    |
| `POST /v1/leads/actions` | admin, growth manager | `assign_to_me`, `unassign` or `do_not_contact` for up to 500 leads                                                                                   |
| `POST /v1/leads/export`  | admin, growth manager | The filtered list as CSV, up to 5,000 rows, never with contact details                                                                               |

"Do not contact" adds the brand's domain to the suppression list, which the compliance gate checks before every send. Viewers see contact emails masked. Assignments, do-not-contact and exports are written to the audit log (an export records the row count and which filters were used, not the rows). CSV cells that start with `=`, `+`, `-` or `@` are prefixed so spreadsheets do not run them as formulas.

## Lead imports

| Endpoint                   | Who                   | What                                                                                                |
| -------------------------- | --------------------- | --------------------------------------------------------------------------------------------------- |
| `POST /v1/imports/preview` | admin, growth manager | What importing a CSV would do: guessed columns, counts, per-row results. Saves nothing              |
| `POST /v1/imports`         | admin, growth manager | Import it: new brands (each with a Discovered lead), new contacts, blanks filled on existing brands |

The body carries the file text (up to 5,000 rows; JSON requests may be up to 4 MB), a `sourceNote` saying where the list came from, an optional column `mapping`, a `defaultCountry` and `ukCorporate`. Brands are matched by normalised website; rows without a website, outside India, the UAE and the UK, or on the do-not-contact list are skipped with a reason. Contacts get a lawful basis by fixed rules: legitimate interest in India and the UAE; in the UK only when the importer confirms they are corporate subscribers, and never for free webmail. Each contact's `basisNote` records the file, the date and the source. One import runs at a time per workspace. The audit entry holds the file name and counts, never rows. The rules live in `apps/api/src/imports/plan.ts` and have unit tests; the privacy-law review (team task 9) should confirm them.

## Campaigns

| Endpoint                         | Who                   | What                                                                                       |
| -------------------------------- | --------------------- | ------------------------------------------------------------------------------------------ |
| `GET /v1/campaigns`              | everyone signed in    | Every campaign, newest first, with its brand count and whether the strategist is working   |
| `GET /v1/campaigns/options`      | everyone signed in    | Active lead offers with their default sequence, ICPs, and the workspace's categories       |
| `POST /v1/campaigns/preview`     | admin, growth manager | Who a campaign with these settings would reach, and why others are left out. Saves nothing |
| `POST /v1/campaigns`             | admin, growth manager | Create a draft: plans the brands and asks the strategist                                   |
| `GET /v1/campaigns/:id`          | everyone signed in    | One campaign with its plan and its brands in contact order                                 |
| `PATCH /v1/campaigns/:id`        | admin, growth manager | Change a draft's name, sequence or daily limit                                             |
| `POST /v1/campaigns/:id/refresh` | admin, growth manager | Choose the audience again with today's scores; removed brands stay removed                 |
| `POST /v1/campaigns/:id/plan`    | admin, growth manager | Ask the strategist again                                                                   |
| `POST /v1/campaigns/:id/drafts`  | admin, growth manager | Ask the drafting agent to write first emails (about two days' worth, kept topped up)       |
| `GET /v1/campaigns/:id/messages` | everyone signed in    | The campaign's emails with the findings they cite; contact emails masked for viewers       |
| `POST /v1/campaigns/:id/brands`  | admin, growth manager | Take brands out (their emails stop, unsent drafts go) or put them back where they were     |
| `DELETE /v1/campaigns/:id`       | admin, growth manager | Delete a draft; its brands become free for other campaigns                                 |

Only drafts can be changed (409 otherwise); starting a campaign comes with sending (PR 23). The daily limit is 1 to 100 first emails; keep it at 15 or less while sending from xyratek.in. A brand is in at most one open campaign; creating and refreshing take a lock so two people cannot plan the same brand twice. Every change is in the audit log with counts only.

## Review queue

| Endpoint                        | Who                             | What                                                                                                                                                                |
| ------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/review`                | admin, growth manager, reviewer | Emails waiting for review (drafted, brand still planned), in contact order, up to 50, with the person, the findings, warnings and send checks. `campaignId` filters |
| `GET /v1/review/count`          | everyone signed in              | How many are waiting, for the menu badge                                                                                                                            |
| `POST /v1/messages/:id/approve` | admin, growth manager, reviewer | Approve, optionally with an edited `subject` or `body`                                                                                                              |
| `POST /v1/messages/:id/reject`  | admin, growth manager, reviewer | Reject with a `reason` (`wrong_facts`, `wrong_person`, `tone`, `not_a_fit`, `do_not_contact`, `other`) and an optional `note`                                       |
| `POST /v1/messages/:id/redraft` | admin, growth manager, reviewer | Throw the draft away; the drafting agent writes a new one                                                                                                           |
| `POST /v1/messages/:id/reopen`  | admin, growth manager, reviewer | Move an approved or rejected email back to review, if it has not been sent                                                                                          |

An approved email is final text: an edit that leaves any `{placeholder}` in it, or changes the opt-out line (`OPT_OUT_LINE`), is refused with a 400. An email someone else has already reviewed gives a 409. `not_a_fit` and `do_not_contact` take the brand out of the campaign; `do_not_contact` also puts its domain on the do-not-contact list. Approving moves the lead to Approved. A rejection frees the slot, so the drafting agent drafts the next brand in line. The reviewer's note stays on the email and never goes into the audit log, which records only the reason and whether the email was edited.

## Compliance gate

| Endpoint                                           | Who                   | What                                                                                                               |
| -------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `GET /v1/compliance`                               | everyone signed in    | The kill switch, the daily limit (`SENDING_DAILY_LIMIT`), and each country's rules with its confirmation           |
| `POST /v1/compliance/pause`                        | admin, growth manager | Pause all sending in the workspace                                                                                 |
| `POST /v1/compliance/resume`                       | admin, growth manager | Resume sending                                                                                                     |
| `POST /v1/compliance/countries/:country/confirm`   | admin                 | Confirm a country's rules were checked, with a `note` (10 to 500 characters) saying who checked and what they said |
| `DELETE /v1/compliance/countries/:country/confirm` | admin                 | Withdraw it: nothing more is sent to that country                                                                  |
| `GET /v1/campaigns/:id/gate`                       | everyone signed in    | What the gate says now about each approved, unsent email, with counts per reason                                   |

The gate itself is `checkGate()` in `packages/db/src/gate.ts`, so the sender (PR 23) runs exactly the same rules right before each send. Its verdict is `pass`, `wait` (paused, country not confirmed, campaign not started, a daily limit reached, outside sending hours in the person's country) or `block` (not approved, already sent, brand removed, no contact, invalid or risky email, consent needed, on the do-not-contact list, a UK personal mailbox, the brand emailed by another campaign in the last 90 days, no opt-out line, no sender, a placeholder left, a first email pretending to be a reply). A block outweighs a wait. `COUNTRY_RULES` holds each country's law, the rules in words, sending hours and the questions for the privacy review. These are the rules the software applies, not legal advice.

## Mailboxes and starting campaigns

| Endpoint                         | Who                   | What                                                                                                                         |
| -------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/mailboxes`              | everyone signed in    | Connected mailboxes (status, daily limit, first emails in the last 24 hours, last problem), and whether one can be connected |
| `POST /v1/mailboxes/connect-url` | admin                 | The Google sign-in link. `redirectUri` must be this app's `/mailboxes/callback` (an origin in `CORS_ORIGINS`)                |
| `POST /v1/mailboxes/complete`    | admin                 | Finish connecting with Google's `code` and the signed `state`; the person and workspace must match who started               |
| `PATCH /v1/mailboxes/:id`        | admin                 | `dailyLimit`, 1 to 50                                                                                                        |
| `POST /v1/mailboxes/:id/test`    | admin                 | Ask for a test email from the mailbox to itself (sent within a minute; 409 if the mailbox needs reconnecting)                |
| `DELETE /v1/mailboxes/:id`       | admin                 | Disconnect, and ask Google to forget the access                                                                              |
| `POST /v1/campaigns/:id/start`   | admin, growth manager | Start or resume: approved emails may go out, each through the gate. Also starts drafting if nobody did                       |
| `POST /v1/campaigns/:id/pause`   | admin, growth manager | Pause a running campaign                                                                                                     |

Connecting needs `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` (a separate, Internal Google client) and `MAILBOX_TOKEN_KEY`; see `docs/sending.md`. The refresh token is stored encrypted and never returned. The `state` is signed with `MAILBOX_TOKEN_KEY` and lasts 10 minutes. "Write first emails" and removing brands also work on running and paused campaigns; other changes are for drafts only.

## Inbox

| Endpoint                    | Who                             | What                                                                                                                                                                                |
| --------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/inbox?show=`       | admin, growth manager, reviewer | Replies, newest first, up to 100, with our email beside each. `show`: `to_sort` (default), `interested`, `later`, `closed`, `automatic` (bounces, opt-outs, out-of-office) or `all` |
| `GET /v1/inbox/count`       | everyone signed in              | Replies waiting to be sorted, for the menu badge                                                                                                                                    |
| `POST /v1/replies/:id/sort` | admin, growth manager, reviewer | `as`: `interested`, `later`, `not_interested` (closes the lead), `wrong_person` or `opt_out` (also blocks the address). Can be sorted again                                         |

Replies hold people's details, so viewers cannot read them, and their text never goes to the audit log or to AI.

## Agent console and audit log

| Endpoint              | Who                   | What                                                                                                                                                 |
| --------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/agents`      | everyone signed in    | Per agent (crawler, research, scoring, strategist): last run, runs in 24 hours and 7 days, problems in 7 days, latest problem. This month's AI spend |
| `GET /v1/agents/runs` | everyone signed in    | Recent agent runs, newest first. `agent`, `problems=true`, `limit` (up to 100) and `before` (a run's id)                                             |
| `GET /v1/audit`       | admin, growth manager | The audit log in plain words, newest first. `actor`, `limit` and `before` (an entry's id)                                                            |

Runs are the agents' entries in the audit log (`company.crawled`, `company.researched`, `lead.scored`); `apps/api/src/common/actions.ts` turns every action into plain words and decides what counts as a problem. Spend comes from `model_calls` against `MODEL_MONTHLY_BUDGET_USD`. Paging uses the last row's id, so entries written in the same transaction are neither skipped nor repeated. Neither endpoint returns message text or anyone's contact details.

## Typed client (packages/api-client)

The web app calls the API through `@xyratek/api-client`, whose types are generated from the API's OpenAPI document. After adding or changing an endpoint:

```bash
pnpm --filter @xyratek/api-client generate   # builds the API, writes openapi.json and src/schema.d.ts
```

Commit both generated files with the endpoint change, so the dashboard and the API never drift apart.

## Tests

`pnpm test` runs the end-to-end tests in `apps/api/test` against the real app and the database in `.env` (migrated and seeded). Tests run through SWC because it keeps decorator metadata.
