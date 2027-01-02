# Sending email

Approved emails go out from a Gmail mailbox on your Google Workspace, such as kishore@xyratek.in. The sender
sends one at a time, a few minutes apart, only in sending hours, and only after the compliance gate passes each
email. Nothing is sent that a person did not approve in the review queue.

## One-time setup (about 20 minutes, free)

Connecting a mailbox needs its **own** Google OAuth client, in a **separate** Google Cloud project whose user
type is **Internal**. Do not reuse the sign-in client from `docs/sign-in.md`: that one must stay External so
invited teammates with any Google account can sign in, and an External app that asks for Gmail access shows
Google's "unverified app" warning until Google reviews it. An Internal app can only be used by people in your
own Workspace, which is exactly right for sending from your own mailbox.

Do these steps signed in to Google as a Workspace admin (or as kishore@xyratek.in if that account can create
projects).

1. **Create the project.** Open https://console.cloud.google.com, choose _Select a project › New project_,
   name it `xyratek-sending`, and make sure the _Organization_ is xyratek.in. Create it and select it.
2. **Turn on the Gmail API.** _APIs & Services › Library_, search for _Gmail API_, open it, press _Enable_.
3. **Set up the consent screen.** Open _Google Auth Platform_ (or _APIs & Services › OAuth consent screen_).
   - App name: `Xyratek Growth Engine sending`. Support email: kishore@xyratek.in.
   - **Audience: Internal.** If Internal is missing, the project is not inside the xyratek.in organization:
     go back to step 1.
   - Contact email: kishore@xyratek.in. Agree and create.
4. **Add the permissions.** _Data access › Add or remove scopes_, then add:
   - `https://www.googleapis.com/auth/gmail.send` (send the approved emails)
   - `https://www.googleapis.com/auth/gmail.readonly` (read replies and bounces, used from PR 24)
   - `openid`, `email` and `profile`. Save.
5. **Create the client.** _Clients › Create client_, type _Web application_, name `sending`.
   - Authorised redirect URI: `http://localhost:3000/mailboxes/callback` (development and the office PC). With the
     Cloudflare Tunnel, add `https://app.xyratek.in/mailboxes/callback` too (`docs/office-pc.md`, step 9).
   - Create, then copy the _Client ID_ and _Client secret_.
6. **Allow it in Workspace, if asked.** Gmail permissions are "restricted". If connecting later says the app is
   blocked, a Workspace admin opens https://admin.google.com › _Security › Access and data control › API
   controls_, finds the app under _Manage third-party app access_, and sets it to _Trusted_ (or allows internal
   apps to use restricted Google Workspace APIs).
7. **Put the settings in `.env`** on the computer that runs the app. Never paste them into chat, GitHub or a
   document:

   ```
   GMAIL_CLIENT_ID=the client ID from step 5
   GMAIL_CLIENT_SECRET=the client secret from step 5
   MAILBOX_TOKEN_KEY=a new key (see below)
   ```

   Make the key once, in PowerShell or a terminal, and paste the result after `MAILBOX_TOKEN_KEY=`:

   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

   Keep this key safe and never change it. It encrypts the mailbox's access in the database; if it changes,
   every mailbox must be connected again.

8. **Restart** (`pnpm dev`). The workers' start-up line should say `sending: on (...)`.

## Connect the mailbox

1. Sign in to the app as an admin and open _Settings › Mailboxes_.
2. Press **Connect Gmail**, choose kishore@xyratek.in, and allow both permissions.
3. You come back to Settings with "Connected kishore@xyratek.in". Check the daily limit: keep it at 15 or less
   while sending from xyratek.in.

## Send a campaign

1. An admin confirms the country in _Settings › Country rules_ (after the privacy review).
2. Approve the first emails in the Review queue.
3. On the campaign page, press **Start campaign**. The _Send checks_ panel shows what is ready, waiting and
   blocked, and why.
4. To stop: **Pause campaign** (one campaign) or the switch at the top of every page (everything at once).

## How the sender works

- `send-sweep` runs every minute on the `sending` queue. For each connected mailbox, it waits at least
  `SEND_GAP_MINUTES` (default 4) since that mailbox's last email, then takes approved, unsent emails in running
  campaigns in contact order, runs `checkGate()` on each, and sends the first that passes. One email per
  mailbox per sweep.
- Daily limits: each mailbox sends at most its own limit (1 to 50, default 15) and never more than
  `SENDING_DAILY_LIMIT` first emails in 24 hours.
- The email is plain text, UTF-8, from the mailbox's name, with our own `Message-ID` (to match replies in PR 24)
  and a `List-Unsubscribe` header that mails a stop request back to the mailbox. Names and subjects cannot add
  headers.
- **Never twice.** An email is marked sent before it goes to Gmail. If Gmail cannot be reached, the mark is taken
  off and it is tried again later. If the sender stopped at exactly the wrong moment, an email could be marked
  sent without going out; it can never go out twice.
- If Google refuses the mailbox's access (removed, expired), the mailbox shows **Reconnect** in Settings, its
  email goes back in the queue, and nothing more is sent from it until it is reconnected. If Gmail refuses one
  email, that email is marked bounced with Gmail's reason.
- The refresh token is encrypted with AES-256-GCM (`encryptSecret()` in `packages/db/src/secrets.ts`). It is
  never logged, returned by the API, or written to the audit log. Disconnecting asks Google to forget it.
- After sending: the email is _Sent_ (with Gmail's ids), the brand is _in sequence_ in the campaign, the lead is
  _In sequence_, and the audit log says "First email sent".

## The test email

**Send a test email** in Settings › Mailboxes (admins) asks the sender for one email **from the mailbox to its own address**, never to anyone else. The sender sends it within a minute (not while sending is paused), and the panel says when it went. It needs no approval or gate because it reaches no brand; it is the only email that does not go through `checkGate()` (AGENTS.md rule 15). If Google refuses, the mailbox shows why.

## Replies, bounces and opt-outs

`inbox-sweep` runs every 5 minutes on the `sending` queue (it needs the `gmail.readonly` permission). It lists the mailbox's new mail (`after:<last check, less 10 minutes> -from:me`) and keeps **only** emails in threads we started: the same Gmail thread as one of our emails, or, for a bounce in a thread of its own, one that quotes our `Message-ID`. Everything else in the mailbox is looked at only to see that it is not ours, and is never stored.

Fixed rules (`apps/workers/src/replies/classify.ts`, no AI) sort each one:

| Kind          | How it is recognised                                                                                                                                                     | What happens                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Bounce        | From mailer-daemon or postmaster, a delivery-status report, or a subject such as "Delivery Status Notification (Failure)"                                                | Our email is marked bounced, the address is marked not working, the brand's emails stop  |
| Out of office | `Auto-Submitted`, `X-Autoreply` or `Precedence: auto_reply` headers, or a subject such as "Automatic reply" or "Out of office"                                           | Stored; the brand's emails carry on                                                      |
| Opt-out       | The new text is just "no", "no thanks" or "stop"; or it asks to unsubscribe, be removed or not be emailed; or the subject is "unsubscribe" (the List-Unsubscribe header) | The address goes on the do-not-contact list, the brand's emails stop, the lead is closed |
| Reply         | Anything else                                                                                                                                                            | The brand's emails stop, the lead is Replied, and it waits in the Inbox                  |

Only the new text of a reply is kept (the quoted email is cut off). People sort replies in the Inbox and answer them in Gmail. The gate blocks any further email to a brand whose sequence stopped.

## Follow-up emails

A campaign's sequence says on which day after the first email each follow-up goes (by default day 4 and day 9).

- **Drafted** by `draft-sweep`, about 24 hours before each is due (`FOLLOW_UP_LEAD_HOURS`), only for brands still _in sequence_ (not replied, bounced, opted out or taken out), in active campaigns, and only once every earlier email has gone out or was rejected or skipped by a person. `draft-message` writes it for **the person who got the first email**, with the subject `Re: <first subject>`. The AI (bulk, free tier) sees the brand's public findings and our earlier email _templates_ (`{first_name}`, never a name), and is asked for one new finding; the same checks as first emails apply. Without AI, a short fixed follow-up is used; the last one says we won't write again.
- **Reviewed** in the Review queue like first emails. Rejecting one skips it; the next still comes.
- **Sent** by the sender, after `checkGate()`: from **the mailbox that sent the first email**, in its Gmail thread (`threadId`), with `In-Reply-To` and `References` set to our earlier `Message-ID`s. The gate also waits while it is _not due_ (first sent + the step's day) or _an earlier email is still unsent_, and blocks a follow-up when the first email never went out. Follow-ups do not count against the daily limit for first emails.
- After the last email of the sequence, the brand is _emails ended_ (`finished`) in the campaign.
- **A reply, bounce or opt-out cancels** every follow-up not yet sent (marked _skipped_ with the reason), so nobody reviews one that is no longer needed. Taking a brand out of the campaign also stops its follow-ups; putting it back carries on where it was.
