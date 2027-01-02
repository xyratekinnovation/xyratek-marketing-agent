# Running on the office PC (go-live)

Until the first payment buys a server, the whole system runs on one Windows PC in the office: the dashboard, the
API, the agents, the database and the sender, all in Docker Desktop. It costs nothing beyond the PC and its
electricity. Everything is in `deploy/office`:

| File                | What it does                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------------- |
| `setup.ps1`         | First time: creates `deploy/office/.env` with new passwords and keys, and the backup passphrase |
| `update.ps1`        | Builds and starts everything; after each merged pull request, updates to the latest `main`      |
| `start.ps1`         | Starts Docker Desktop and the system (run by Windows when you sign in)                          |
| `install-tasks.ps1` | Sets up the start task and the nightly backup task, and stops the PC sleeping                   |
| `backup.ps1`        | Encrypted backup of the database and the settings, copied to Google Drive                       |
| `restore.ps1`       | Brings a backup back                                                                            |
| `status.ps1`        | Health check: running, reachable, last backup, tasks, keys, disk space                          |
| `invite.ps1`        | Invites the first admin (and creates the workspace)                                             |
| `compose.yml`       | The services; the dashboard listens on this PC only (`127.0.0.1:3000`)                          |

Run each script from the project folder in PowerShell, like this:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\office\status.ps1
```

## What the PC needs

- Windows 10 or 11, 64-bit, with virtualisation on (Docker Desktop checks this).
- 16 GB of memory is comfortable; 8 GB works if nothing else heavy runs. 50 GB free disk.
- On all the time, plugged in, on a wired or stable connection. A UPS helps: a power cut stops everything
  until someone signs in again.
- Used by one Windows account that stays signed in (lock the screen with Windows+L; do not sign out).

## Go-live, step by step

### 1. Install three programs (free)

1. **Docker Desktop**: <https://www.docker.com/products/docker-desktop/>. Accept the WSL 2 setup it offers, restart,
   open it once and finish its first screens. In **Settings**, **General**, tick **Start Docker Desktop when you
   sign in**. (Docker Desktop is free for small businesses: under 250 people and under $10 million a year.)
2. **Git for Windows**: <https://git-scm.com/download/win> (the defaults are fine).
3. **Google Drive for desktop**: <https://www.google.com/drive/download/>, signed in with the company Google
   account. In **My Drive**, make a folder called `Xyratek backups`. Note its path in File Explorer, usually
   `G:\My Drive\Xyratek backups`.

### 2. Get the code

In PowerShell:

```powershell
mkdir C:\Xyratek
cd C:\Xyratek
git clone https://github.com/xyratekinnovation/xyratek-marketing-agent.git
cd xyratek-marketing-agent
```

Keep it outside OneDrive, Desktop and Documents (those may be synced, and syncing the database breaks it).

### 3. Create the settings

```powershell
powershell -ExecutionPolicy Bypass -File deploy\office\setup.ps1
```

It fills in every password and key, and shows the **backup passphrase once**. Write it down and keep it away
from the PC (a password manager, or on paper in the office safe). Without it no backup can be opened; with it,
everything can be rebuilt on another PC.

### 4. Fill in the rest of the settings

Open `deploy\office\.env` in Notepad (`notepad deploy\office\.env`) and fill in:

- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: the sign-in Google client from `docs/sign-in.md`. The one made
  for local development works as it is if it has the redirect URI
  `http://localhost:3000/api/auth/callback/google`.
- `GEMINI_API_KEY`: the free key (<https://aistudio.google.com/apikey>). Without it the agents use fixed rules and
  templates.
- `BACKUP_DIR`: the Google Drive folder from step 1, for example `G:\My Drive\Xyratek backups`.

Leave `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET` empty for now (step 8). Never paste this file anywhere.

### 5. Build and start

```powershell
powershell -ExecutionPolicy Bypass -File deploy\office\update.ps1
```

The first build takes 10 to 20 minutes. It ends with `Running. Open http://localhost:3000`.

Then invite the first admin, which also creates the **Xyratek Innovation** workspace (empty: no sample data):

```powershell
powershell -ExecutionPolicy Bypass -File deploy\office\invite.ps1 kishore@xyratek.in
```

Open <http://localhost:3000> and sign in with that Google account. Invite everyone else from **Settings**, **Team
and roles**.

If you ran the development setup on this PC before (`pnpm dev`), stop it: both use port 3000. The two keep
separate data.

### 6. Make it run by itself

Open PowerShell with **Run as administrator** (same Windows user), go to the project folder and run:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\office\install-tasks.ps1 -NoSleep
```

This adds two Windows tasks: **Xyratek start** (when you sign in) and **Xyratek backup** (every night at 23:30,
or as soon as the PC is back on if it was off). `-NoSleep` stops the PC sleeping while plugged in.

Check it: restart the PC, sign in, wait five minutes, then run `status.ps1`.

Also in Windows Update: **Advanced options**, set **Active hours** to office hours, so updates restart the PC at
night. After any restart, someone must sign in for the system to start.

### 7. Check the backup once by hand

```powershell
powershell -ExecutionPolicy Bypass -File deploy\office\backup.ps1
```

Two files appear in `G:\My Drive\Xyratek backups`: `xyratek-db-<date>.xybk` (the database) and
`xyratek-settings-<date>.xybk` (the settings file). Both are encrypted with the passphrase. Thirty days are kept,
and always the newest seven.

### 8. Sending (Gmail)

1. Make the Gmail Google client, **Internal**, as in `docs/sending.md` ("Google setup"). Its authorised redirect
   URIs: `http://localhost:3000/mailboxes/callback`, and also `https://<your tunnel address>/mailboxes/callback`
   if you use the tunnel (step 9).
2. Put `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET` in `deploy\office\.env`, set `SENDING_ENABLED=true`, and run
   `update.ps1` again.
3. In the dashboard: **Settings**, **Mailboxes**, **Connect Gmail**, signed in as kishore@xyratek.in.
4. Press **Send a test email**. Within a minute an email titled "Xyratek test email" arrives in that same inbox.
   It goes only to the mailbox itself. If it arrives, sending works.
5. Nothing goes to any brand until all of these are true: an admin has confirmed the country in **Settings**,
   **Country rules** (after the privacy review), a campaign is started, and each email was approved in the Review
   queue. The switch at the top of every page stops all sending at once.

### 9. Optional: teammates from anywhere (Cloudflare Tunnel)

Without this, the dashboard opens only on the office PC. With it, invited teammates open
`https://app.xyratek.in` from anywhere. The PC makes an outgoing connection to Cloudflare, so no ports are opened.
It is free, but **the xyratek.in DNS must move to Cloudflare**, which carries risk: copy every existing DNS
record first, especially the Google Workspace **MX**, SPF, DKIM and DMARC records, or company email stops.

1. Create a free Cloudflare account and add the site `xyratek.in` (Free plan). Check that every existing record
   was imported, then change the nameservers at your domain registrar as Cloudflare says.
2. In Cloudflare **Zero Trust**, **Networks**, **Tunnels**, create a tunnel (type Cloudflared). Copy its token.
3. Add a public hostname: `app.xyratek.in`, service `HTTP`, URL `web:3000`.
4. Optional second lock: **Access**, **Applications**, add `app.xyratek.in` with a rule allowing only your team's
   emails.
5. In `deploy\office\.env`: `CLOUDFLARE_TUNNEL_TOKEN=<the token>` and `APP_URL=https://app.xyratek.in`.
6. Add `https://app.xyratek.in/api/auth/callback/google` to the sign-in Google client, and
   `https://app.xyratek.in/mailboxes/callback` to the Gmail client. Then run `update.ps1`.

From then on everyone, including the office PC, uses `https://app.xyratek.in`.

## Every week: the admin's check

```powershell
powershell -ExecutionPolicy Bypass -File deploy\office\status.ps1
```

Everything should say `OK`, with a backup from last night that is also in Google Drive. Anything marked `CHECK`
says what to do.

## After each merged pull request

```powershell
powershell -ExecutionPolicy Bypass -File deploy\office\update.ps1
```

It gets the latest `main`, rebuilds, updates the database and restarts. If it fails, the previous version keeps
running and the log is in `deploy\office\logs`.

## Restoring

**On the same PC** (for example after a bad import), with the system running:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\office\restore.ps1 -File "G:\My Drive\Xyratek backups\xyratek-db-2027-01-05_2330.xybk"
```

It asks you to type `RESTORE`, makes a backup of the data as it is now, then replaces everything with the
backup's, all or nothing.

**On a new PC** (the old one is lost):

1. Steps 1 and 2 above, and let Google Drive sync the backup folder.
2. Open the newest settings backup (it asks for the passphrase):
   `powershell -ExecutionPolicy Bypass -File deploy\office\restore.ps1 -File "G:\My Drive\Xyratek backups\xyratek-settings-<newest>.xybk"`
3. Rename `deploy\office\.env.restored` to `.env`.
4. Run `update.ps1`, then restore the newest `xyratek-db-...xybk` as above. Then step 6.

Mailboxes keep working, because `MAILBOX_TOKEN_KEY` comes back with the settings.

## What the scripts never do

- They never print a password, key or token (except the backup passphrase, once, in `setup.ps1`).
- The dashboard is not reachable from other computers except through the tunnel. The database, queue and API
  have no open ports at all.
- No unencrypted copy of the data leaves the PC. The dump made during a backup is deleted as soon as it is
  encrypted.
