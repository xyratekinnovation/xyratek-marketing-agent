// Google OAuth for connecting a Gmail mailbox: the consent link, exchanging the code for tokens, and revoking.
// Tokens are never logged or returned to the browser.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const GMAIL_SCOPES = [
  "openid",
  "email",
  "profile",
  // Send the emails people approved.
  "https://www.googleapis.com/auth/gmail.send",
  // Read replies and bounces in the threads we started (PR 24).
  "https://www.googleapis.com/auth/gmail.readonly",
];

export function authUrl(o: { clientId: string; redirectUri: string; state: string; loginHint?: string }): string {
  const q = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPES.join(" "),
    access_type: "offline",
    // Always ask, so Google returns a refresh token even when reconnecting.
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state: o.state,
    ...(o.loginHint ? { login_hint: o.loginHint } : {}),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export class GoogleRefused extends Error {}

/** Exchanges the code Google sent back for a refresh token and the account's email and name. */
export async function exchangeCode(o: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): Promise<{ refreshToken: string; email: string; name: string }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: o.code,
      client_id: o.clientId,
      client_secret: o.clientSecret,
      redirect_uri: o.redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    refresh_token?: string;
    id_token?: string;
    scope?: string;
    error?: string;
  };
  if (!res.ok) throw new GoogleRefused(`Google refused the connection (${body.error ?? res.status}). Try again.`);
  if (!body.refresh_token)
    throw new GoogleRefused(
      "Google did not give long-term access. Remove the app under Security › Third-party access in the Google account, then connect again.",
    );
  if (!body.scope?.includes("gmail.send")) {
    throw new GoogleRefused("Permission to send email was not granted. Connect again and tick every box.");
  }
  // The ID token came straight from Google over TLS, so reading its claims without checking the signature is safe.
  const claims = JSON.parse(Buffer.from(body.id_token?.split(".")[1] ?? "", "base64url").toString("utf8") || "{}") as {
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  if (!claims.email || claims.email_verified === false)
    throw new GoogleRefused("Google did not confirm the email address.");
  return { refreshToken: body.refresh_token, email: claims.email.toLowerCase(), name: claims.name ?? claims.email };
}

/** Best effort: tells Google to forget the access. */
export async function revoke(token: string): Promise<void> {
  await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}

/** A signed, 10-minute "state" tying Google's answer to the person and workspace that started the connection. */
export function signState(p: { workspaceId: string; userId: string }, key: string, now = Date.now()): string {
  const payload = Buffer.from(
    JSON.stringify({ w: p.workspaceId, u: p.userId, e: now + 10 * 60_000, n: randomBytes(8).toString("hex") }),
  ).toString("base64url");
  return `${payload}.${mac(payload, key)}`;
}

export function readState(
  state: string,
  key: string,
  now = Date.now(),
): { workspaceId: string; userId: string } | null {
  const [payload, sig] = state.split(".");
  if (!payload || !sig) return null;
  const want = Buffer.from(mac(payload, key));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { w: string; u: string; e: number };
  return p.e > now ? { workspaceId: p.w, userId: p.u } : null;
}

const mac = (payload: string, key: string) =>
  createHmac("sha256", Buffer.from(key, "base64")).update(`mailbox-state:${payload}`).digest("base64url");
