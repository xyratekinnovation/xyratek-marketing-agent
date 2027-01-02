# Deploying (staging server)

> Until a server is bought, everything runs on the office PC instead: see `docs/office-pc.md`.

The whole platform runs on one server with Docker Compose: PostgreSQL, Valkey, the API, the workers, the dashboard, and Caddy in front for HTTPS. The plan is the Oracle Cloud Always Free Arm server; any Ubuntu server with 2 CPUs and 8 GB of memory or more works the same way.

| File                           | What it is                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------ |
| `deploy/Dockerfile`            | Production images for `web`, `api` and `workers`, built from the repo root     |
| `deploy/compose.yml`           | Every service, its memory limit and the private network; only Caddy is exposed |
| `deploy/Caddyfile`             | HTTPS for both domains, security headers, and the staging password             |
| `deploy/.env.example`          | Settings and secrets; copied to `deploy/.env` on the server only               |
| `deploy/deploy.sh`             | Updates the server to a commit, applies migrations, restarts, checks health    |
| `.github/workflows/deploy.yml` | Runs `deploy.sh` over SSH after CI passes on `main`                            |

Until the server exists, the Deploy workflow skips itself with a notice; CI still builds all three images on every pull request, so they are known to work.

## Who can get in

- The dashboard needs Sign in with Google, for invited people only (`docs/sign-in.md`).
- The API's public address is closed behind a shared staging password except `/health` and `/health/ready`, because only the dashboard's server calls it, over the private network.

## One-time server setup

### 1. Create the server (Oracle Cloud)

1. In the Oracle Cloud console: **Compute**, **Instances**, **Create instance**.
2. **Image**: Canonical Ubuntu 24.04. **Shape**: Ampere, `VM.Standard.A1.Flex`, 2 OCPUs, 12 GB memory (the Always Free allowance). If it says out of capacity, try again later or another availability domain.
3. **Networking**: keep the default public subnet and **Assign a public IPv4 address**.
4. **SSH keys**: upload your public key (on Windows: `ssh-keygen -t ed25519` in PowerShell, then upload `C:\Users\<you>\.ssh\id_ed25519.pub`).
5. **Boot volume**: 100 GB (the free allowance is 200 GB in total).
6. Create, and note the **public IP address**.
7. Open the web ports: **Networking**, **Virtual cloud networks**, your VCN, **Security lists**, **Default security list**, **Add ingress rules**: source `0.0.0.0/0`, TCP, destination ports `80,443`.

### 2. DNS

At your domain registrar, add two **A records** pointing at the server's public IP:

- `staging.xyratek.in`
- `api.staging.xyratek.in`

### 3. Prepare the server

SSH in (`ssh ubuntu@<public-ip>`), then:

```bash
# Ubuntu images on Oracle block web traffic in the server's own firewall too: open 80 and 443.
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p udp --dport 443 -j ACCEPT
sudo netfilter-persistent save

# Docker (official packages)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu
sudo systemctl enable --now docker
# Log out and back in so the docker group applies.

# Automatic security updates
sudo apt-get install -y unattended-upgrades
```

### 4. Get the code onto the server

The server only needs to read the repository. Give it a read-only deploy key:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N "" -C "xyratek staging server"
cat ~/.ssh/github_deploy.pub
```

On GitHub: the repository, **Settings**, **Deploy keys**, **Add deploy key**, paste it, leave **Allow write access** off. Then:

```bash
cat >> ~/.ssh/config <<'CONF'
Host github.com
  IdentityFile ~/.ssh/github_deploy
CONF
git clone git@github.com:xyratekinnovation/xyratek-marketing-agent.git ~/xyratek
```

### 5. Settings and secrets

```bash
cd ~/xyratek
cp deploy/.env.example deploy/.env && chmod 600 deploy/.env
openssl rand -hex 24   # run twice: one for POSTGRES_PASSWORD, one for REDIS_PASSWORD
docker run --rm caddy:2-alpine caddy hash-password --plaintext 'choose-a-staging-password'
nano deploy/.env
```

Fill in the domains, `ACME_EMAIL`, the two passwords, `BETTER_AUTH_SECRET` (`openssl rand -hex 32`), the Google client ID and secret (`docs/sign-in.md`), the staging password hash for the API (inside single quotes), `GEMINI_API_KEY`, and `SENTRY_DSN` (below). Share the staging password with the team through a password manager, never in chat or email.

### 6. First start

```bash
./deploy/deploy.sh
```

The first build takes 5 to 10 minutes. Then invite the first admin and sign in:

```bash
docker compose -f deploy/compose.yml --env-file deploy/.env run --rm --no-deps api \
  node node_modules/@xyratek/db/dist/invite.js kishore@xyratek.in admin
```

Open `https://staging.xyratek.in`, choose Continue with Google, and check `https://api.staging.xyratek.in/health/ready`.

The staging database starts empty, so the dashboard shows its sample-data notice. A command to load data on the server arrives with the first real data import (Phase 1).

### 7. Automatic deploys from GitHub

Create a key the GitHub workflow uses to reach the server:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/github_actions -N "" -C "github actions deploy"
cat ~/.ssh/github_actions.pub >> ~/.ssh/authorized_keys
cat ~/.ssh/github_actions          # the private key, for the DEPLOY_SSH_KEY secret
ssh-keyscan -t ed25519 localhost | sed "s/^localhost/<public-ip>/"   # for DEPLOY_KNOWN_HOSTS
```

On GitHub: **Settings**, **Environments**, **New environment** named `staging`. In it add:

| Kind     | Name                 | Value                         |
| -------- | -------------------- | ----------------------------- |
| Secret   | `DEPLOY_HOST`        | the server's public IP        |
| Secret   | `DEPLOY_USER`        | `ubuntu`                      |
| Secret   | `DEPLOY_SSH_KEY`     | the private key printed above |
| Secret   | `DEPLOY_KNOWN_HOSTS` | the `ssh-keyscan` line        |
| Variable | `API_DOMAIN`         | `api.staging.xyratek.in`      |

From then on, every merge to `main` deploys after CI passes. To deploy by hand: **Actions**, **Deploy**, **Run workflow**.

## Sentry

One Sentry project serves the web app, API and workers; each report is tagged `service: web | api | workers`, plus the environment and the commit (`SENTRY_RELEASE`).

- **Get the DSN**: in Sentry, **Settings**, **Projects**, your project, **Client Keys (DSN)**. Put it in `deploy/.env` as `SENTRY_DSN`. Locally it is optional: set `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN` in `.env` only to test reporting.
- **What is sent**: errors only, no performance tracing. Before a report leaves, `packages/config/sentry.js` removes cookies, request bodies, query strings, secret headers and user details, and replaces email addresses and phone numbers with `[email]` and `[phone]`. The project stores data in the EU region.
- **What is reported**: API errors that are not the caller's fault (5xx), jobs that failed for good (after their last retry, or refused), worker crashes, and errors in the dashboard's server and browser.

## Day to day

```bash
cd ~/xyratek
docker compose -f deploy/compose.yml --env-file deploy/.env ps            # what is running
docker compose -f deploy/compose.yml --env-file deploy/.env logs -f api   # follow a service's logs
./deploy/deploy.sh                                                        # deploy the latest main by hand
```

Backups of the database (a nightly `pg_dump` to Oracle Object Storage) are added before real lead data goes in (Phase 1).
