import type { GmailMessage } from "../replies/gmail-message.js";

// Sending through the Gmail API with a mailbox's refresh token. Tokens are never logged.

/** Google refused the mailbox's access (removed, expired or missing the send permission): reconnect. */
export class MailboxAuthError extends Error {}
/** Gmail refused this one email (for example an address it cannot deliver to). */
export class SendRejected extends Error {}

export interface MailTransport {
  send(o: { refreshToken: string; raw: string; threadId?: string }): Promise<{ id: string; threadId: string }>;
}

/** The mailbox was connected without permission to read mail: reconnect and allow it. */
export class ReadNotAllowed extends Error {}

/** Reading the mailbox: only to find replies in the threads we started. */
export interface MailReader {
  /** Ids of messages matching a Gmail search, newest first, up to `max`. */
  list(o: { refreshToken: string; query: string; max: number }): Promise<string[]>;
  get(o: { refreshToken: string; id: string }): Promise<GmailMessage>;
}

export class GmailTransport implements MailTransport, MailReader {
  private tokens = new Map<string, { token: string; until: number }>();

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
  ) {}

  private async accessToken(refreshToken: string): Promise<string> {
    const cached = this.tokens.get(refreshToken);
    if (cached && cached.until > Date.now() + 60_000) return cached.token;
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
    if (res.status === 400 || res.status === 401) {
      throw new MailboxAuthError(`Google refused the mailbox's access (${body.error ?? res.status}).`);
    }
    if (!res.ok || !body.access_token) throw new Error(`Google's token service answered ${res.status}.`);
    this.tokens.set(refreshToken, { token: body.access_token, until: Date.now() + (body.expires_in ?? 3600) * 1000 });
    return body.access_token;
  }

  async send({ refreshToken, raw, threadId }: { refreshToken: string; raw: string; threadId?: string }) {
    const token = await this.accessToken(refreshToken);
    const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ raw: Buffer.from(raw, "utf8").toString("base64url"), ...(threadId ? { threadId } : {}) }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await res.json().catch(() => ({}))) as {
      id?: string;
      threadId?: string;
      error?: { message?: string };
    };
    if (res.status === 401 || res.status === 403) {
      this.tokens.delete(refreshToken);
      throw new MailboxAuthError("Gmail refused to send from this mailbox.");
    }
    if (res.status === 400) throw new SendRejected(body.error?.message?.slice(0, 200) ?? "Gmail refused this email.");
    if (!res.ok || !body.id || !body.threadId) throw new Error(`Gmail answered ${res.status}.`);
    return { id: body.id, threadId: body.threadId };
  }

  private async read<T>(refreshToken: string, path: string): Promise<T> {
    const token = await this.accessToken(refreshToken);
    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 401) {
      this.tokens.delete(refreshToken);
      throw new MailboxAuthError("Gmail refused to read this mailbox.");
    }
    if (res.status === 403) throw new ReadNotAllowed("The mailbox was connected without permission to read replies.");
    if (!res.ok) throw new Error(`Gmail answered ${res.status}.`);
    return (await res.json()) as T;
  }

  async list({ refreshToken, query, max }: { refreshToken: string; query: string; max: number }) {
    const ids: string[] = [];
    let page: string | undefined;
    do {
      const q = new URLSearchParams({ q: query, maxResults: String(Math.min(100, max - ids.length)) });
      if (page) q.set("pageToken", page);
      const r = await this.read<{ messages?: { id: string }[]; nextPageToken?: string }>(refreshToken, `messages?${q}`);
      ids.push(...(r.messages ?? []).map((m) => m.id));
      page = r.nextPageToken;
    } while (page && ids.length < max);
    return ids;
  }

  get({ refreshToken, id }: { refreshToken: string; id: string }) {
    return this.read<GmailMessage>(refreshToken, `messages/${encodeURIComponent(id)}?format=full`);
  }
}
