# Database

PostgreSQL 17 with pgvector, managed with Drizzle ORM. Everything lives in `packages/db`.

## First run

```powershell
pnpm infra:up       # start PostgreSQL and Valkey (see local-setup.md)
pnpm db:migrate     # create the tables
pnpm db:seed        # load the fictional "Xyratek (sample)" workspace: 48 brands, their contacts, signals, leads and scores
```

`pnpm db:studio` opens Drizzle Studio, a browser view of the tables.

## Tables

| Area          | Tables                                              | Notes                                                                                                                                                                                                                                                                                                                                                       |
| ------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access        | `workspaces`, `users`, `memberships`                | Roles: admin, growth_manager, reviewer, viewer. Users are global; memberships link them to workspaces.                                                                                                                                                                                                                                                      |
| Offer         | `services`, `icps`                                  | Agents read pitch, proof points and ICP rules from here.                                                                                                                                                                                                                                                                                                    |
| Prospects     | `companies`, `contacts`, `signals`                  | Companies are unique per workspace by domain (case-insensitive). Every signal stores the page it came from. `companies.embedding` holds a 1,024-dimension Voyage vector.                                                                                                                                                                                    |
| Compliance    | `suppressions`                                      | Emails and domains we must never contact. Each contact also carries its lawful basis.                                                                                                                                                                                                                                                                       |
| Qualification | `leads`, `lead_scores`                              | One score per offer per run, versioned and never overwritten; scores are checked to be 0–100.                                                                                                                                                                                                                                                               |
| Campaigns     | `campaigns`, `campaign_leads`                       | A campaign is one offer, its audience settings, its sequence (`steps`, JSON) and daily limit, and the strategist's `plan`. `campaign_leads` lists the brands in contact order, with the fit score when chosen and the strategist's angle. A brand removed by a person keeps its row (`removed`) so a refresh does not add it back.                          |
| Emails        | `messages`                                          | One email to one person for one step of a campaign: the template the AI wrote (with `{first_name}` etc.), the filled subject and body as they would be sent, the findings cited, warnings for the reviewer, and the status (drafted, skipped, approved, rejected, sent, bounced). One per brand per step.                                                   |
| Compliance    | `country_approvals`, `workspaces.sending_paused_at` | An admin's confirmation, with a note, that a country's rules were checked; the compliance gate sends nothing to a country without one. The workspace's kill switch. `messages.sent_at` records when an email went out, for the daily limits.                                                                                                                |
| Sending       | `mailboxes`                                         | A connected Gmail mailbox: address, sender name, the refresh token encrypted with `MAILBOX_TOKEN_KEY`, status (connected or error), daily limit, last send and last problem, and when a test email to itself was asked for and sent. `messages` records which mailbox sent an email and Gmail's message, thread and `Message-ID` ids, for matching replies. |
| Replies       | `replies`                                           | What came back in a thread we started: the kind (reply, auto_reply, bounce, opt_out, by fixed rules), who sent it, the subject, the new text only, when it arrived, and how a person sorted it. Only emails in our threads are stored. `mailboxes.inbox_checked_at` records how far replies were read.                                                      |
| Governance    | `audit_log`                                         | Append-only: a trigger rejects UPDATE and DELETE, even from the database owner. Write with `recordAudit()` in the same transaction as the change. A workspace with entries cannot be deleted.                                                                                                                                                               |

## Workspace isolation

Every table except `users` has a `workspace_id` and row-level security. Application code reaches workspace data only through `withWorkspace(db, workspaceId, fn)`:

1. It opens a transaction.
2. It switches to the `xyratek_app` role (which cannot log in) with `SET LOCAL ROLE`.
3. It sets `app.workspace_id` for that transaction only.

Inside, every query sees only that workspace's rows, and writes into another workspace are rejected. With no workspace set, queries return nothing. The tests in `packages/db/test` prove each of these.

## Changing the schema

1. Edit the TypeScript in `packages/db/src/schema`.
2. `pnpm db:generate` writes a new SQL migration into `packages/db/drizzle`.
3. Read the SQL, then `pnpm db:migrate` locally and `pnpm test`.
4. Commit the schema change and the migration together. Never edit a migration that is already merged.

For SQL that Drizzle can't express (grants, triggers), create an empty migration with `pnpm --filter @xyratek/db exec drizzle-kit generate --custom --name <name>` and write it by hand, as in `0001_security.sql`.

## Starting over locally

`pnpm infra:reset` deletes all local data. Then `pnpm infra:up`, `pnpm db:migrate`, `pnpm db:seed`.
