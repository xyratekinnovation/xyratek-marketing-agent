# Running the database and queue

The platform needs two services next to the apps:

- **PostgreSQL 17 with pgvector:** all data, plus embeddings for lookalike search.
- **Valkey 8:** an open-source, Redis-compatible store that holds the background job queue (BullMQ).

Both are defined in `infra/docker-compose.yml`. The same file runs on a developer PC and on the Oracle Cloud free server. Both services listen on `127.0.0.1` only, so they are never reachable from the internet.

## Option A: on your PC (Docker Desktop)

Needs about 5 GB free disk space: Docker Desktop itself, about 0.5 GB of images, and room for data.

1. Install Docker Desktop for Windows (it uses WSL 2) and start it.
2. In the repo folder, create your `.env` from the example (once):

   ```powershell
   Copy-Item .env.example .env
   ```

3. Start the services and check them:

   ```powershell
   pnpm infra:up      # starts PostgreSQL and Valkey, waits until both are healthy
   pnpm infra:check   # prints versions, installed extensions and a vector test
   ```

   `pnpm infra:check` should print `postgres 17…`, three `extension …` lines (citext, pgcrypto, vector), `vector test 1`, and `valkey PONG`.

4. Day to day: `pnpm dev:all` starts the services and every app together.

## Option B: on the Oracle Cloud free server

Use this if your PC is short of disk space. The server runs the same Compose file; your PC connects through an SSH tunnel, so the database is never exposed publicly. The server set-up and deploy script arrive in PR 7; until then, Option A or a temporary free hosted Postgres is enough for development.

```powershell
# On your PC, after the server is set up (PR 7): forward the two ports, then use the same .env values
ssh -N -L 5432:127.0.0.1:5432 -L 6379:127.0.0.1:6379 ubuntu@<server-ip>
```

## Commands

| Command            | What it does                                       |
| ------------------ | -------------------------------------------------- |
| `pnpm infra:up`    | Start PostgreSQL and Valkey and wait until healthy |
| `pnpm infra:check` | Show versions, extensions and a quick vector test  |
| `pnpm infra:logs`  | Follow the service logs (Ctrl + C to stop)         |
| `pnpm infra:down`  | Stop the services; data is kept                    |
| `pnpm infra:reset` | Stop the services and **delete all local data**    |
| `pnpm dev:all`     | `infra:up`, then start every app                   |

## Troubleshooting

- **"required variable POSTGRES_PASSWORD is missing"**: create `.env` from `.env.example`.
- **Port 5432 or 6379 already in use**: another PostgreSQL or Redis is running. Stop it, or change `POSTGRES_PORT` / `REDIS_PORT` in `.env` and the matching `DATABASE_URL` / `REDIS_URL`.
- **Changed `POSTGRES_PASSWORD` after the first start and now cannot connect**: the password is set when the data volume is first created. Run `pnpm infra:reset` (deletes local data), then `pnpm infra:up`.
