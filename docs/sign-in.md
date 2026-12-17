# Sign-in and roles

People sign in to the dashboard with **Google**. Anyone can try, but only someone with an **invitation** (or who is already a member) gets an account. Turning on 2-Step Verification in each person's Google account is what gives sign-in its second factor, so ask everyone to do that.

## How it works

- **Better Auth** runs inside the web app (`apps/web/src/lib/auth.ts`, routes under `/api/auth`). It stores people, sessions and linked Google accounts in the platform database (`users`, `sessions`, `accounts`, `verifications`).
- **Invitations**: before Better Auth creates an account, it checks `app_may_sign_in(email)`. Without an open invitation the sign-in is refused and the login page says so. At every sign-in, open invitations become memberships (`app_accept_invitations`).
- **Sessions** last a week and are extended while in use. Signing out ends the session everywhere at once.
- **The API** accepts the session as `Authorization: Bearer <token>` (how the web server calls it) or as the session cookie. It looks the token up with `app_session_user()`. The app role cannot read the `sessions`, `accounts` or `verifications` tables at all; it gets only the answers those functions give.
- **Workspaces**: a person can belong to several. The API acts on the one named in the `x-workspace-id` header, or the person's first. The dashboard remembers the choice (account menu, Switch workspace).

## Roles

| Role           | Can                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| Admin          | Everything, including inviting people, changing roles and removing people                               |
| Growth manager | Run campaigns, budgets and rules; pause sending                                                         |
| Reviewer       | Approve or reject drafts; cannot change campaigns, budgets or rules                                     |
| Viewer         | See everything, with other people's emails and phone numbers masked (`k•••@xyratek.in`); change nothing |

The API enforces roles with `@Roles(...)` on each route (`apps/api/src/common/auth.guard.ts`); the dashboard hides what a role cannot do, but the API is what decides. A workspace always keeps at least one admin.

## Set up Google sign-in (once per environment)

Free, and needs no billing account.

1. Open https://console.cloud.google.com with the company Google account and create a project, e.g. "Xyratek Growth Engine". (The Gemini API key from AI Studio may already have made one; either is fine.)
2. **APIs and services**, **OAuth consent screen** (Google Auth Platform):
   - App name "Xyratek Growth Engine", support email, developer contact email.
   - **Audience**: External. Then **Publish app**. Sign-in asks only for name, email and profile picture, which needs no Google review.
3. **Clients**, **Create client**, type **Web application**:
   - **Authorised JavaScript origins**: `http://localhost:3000` and `https://staging.xyratek.in`
   - **Authorised redirect URIs**: `http://localhost:3000/api/auth/callback/google` and `https://staging.xyratek.in/api/auth/callback/google`
4. Copy the **Client ID** and **Client secret** into `.env` (locally) or `deploy/.env` (server) as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Set `BETTER_AUTH_SECRET` to the output of `openssl rand -hex 32` (on Windows without OpenSSL, any 64 random letters and digits). Use a different value on the server.

## Invite the first admin

Everyone after the first admin is invited from **Settings**, **Team and roles**. The first one comes from the command line:

```bash
# Locally: invite into the sample workspace, so the dashboard has data to show
pnpm invite kishore@xyratek.in admin --workspace xyratek-sample

# On the server: creates the "Xyratek Innovation" workspace the first time
docker compose -f deploy/compose.yml --env-file deploy/.env run --rm --no-deps api \
  node node_modules/@xyratek/db/dist/invite.js kishore@xyratek.in admin
```

Then sign in with that Google account. No invitation email is sent: tell the person yourself.

## Local development without Google

Set `AUTH_DEV_BYPASS=true` in `.env`. Sign-in is skipped and you act as an admin of the sample workspace, so you can work on screens without setting up Google. The web app and API both refuse to start with it in production. The Team page still works against the sample workspace, but invitations made this way have no "invited by".
