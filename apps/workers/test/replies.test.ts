// Reading what comes back: the new text of a reply, the fixed sorting rules, Gmail parsing, and a full inbox
// sweep with a fake mailbox, including mail that is not ours (never stored).
import { randomBytes } from "node:crypto";
import { createDb, DEFAULT_STEPS, encryptSecret, schema } from "@xyratek/db";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { env } from "../src/env.js";
import { inboxSweep } from "../src/jobs/inbox-sweep.js";
import { classify, newText } from "../src/replies/classify.js";
import { type GmailMessage, parseGmail } from "../src/replies/gmail-message.js";
import { MailboxAuthError, type MailReader } from "../src/sending/gmail.js";

const msg = (
  o: Partial<{ from: string; subject: string; text: string; headers: Record<string, string>; contentType: string }>,
) => ({
  from: "Priya <priya@oak.example>",
  subject: "Re: Sofas at Oak",
  headers: {},
  contentType: "text/plain",
  text: "",
  ...o,
});

describe("what a reply says", () => {
  it("keeps only the new text, above the quoted email", () => {
    expect(
      newText(
        "Sounds good, send pricing.\n\nPriya\n\nOn Tue, 5 Jan 2027 at 11:30, Kishore <k@x.in> wrote:\n> Hi Priya",
      ),
    ).toBe("Sounds good, send pricing.\n\nPriya");
    expect(newText("Yes please\nOn Tue, 5 Jan 2027 at 11:30, Kishore\n<k@x.in> wrote:\n> old")).toBe("Yes please");
    expect(newText("Call me\n-----Original Message-----\nFrom: x")).toBe("Call me");
    expect(newText("Later\nFrom: Kishore\nSent: Tuesday\nhello")).toBe("Later");
  });

  it.each([
    [
      {
        from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>",
        subject: "Delivery Status Notification (Failure)",
      },
      "bounce",
    ],
    [{ contentType: 'multipart/report; report-type="delivery-status"; boundary=x' }, "bounce"],
    [{ headers: { "auto-submitted": "auto-replied" }, text: "I am away until Monday." }, "auto_reply"],
    [{ subject: "Automatic reply: Sofas at Oak", text: "Away" }, "auto_reply"],
    [{ subject: "Out of office" }, "auto_reply"],
    [{ text: "No\n\nOn Tue wrote:\n> Not relevant? Reply “no”" }, "opt_out"],
    [{ text: "no thanks!" }, "opt_out"],
    [{ subject: "unsubscribe" }, "opt_out"],
    [{ text: "Please remove me from your list." }, "opt_out"],
    [{ text: "Don't email me again" }, "opt_out"],
    [{ text: "No problem, please send the details and pricing." }, "reply"],
    [{ text: "Interesting. Can we talk on Thursday?" }, "reply"],
    [{ text: "Not interested in 3D, but we do need help with COD checks. Could you share more?" }, "reply"],
  ] as const)("sorts %j as %s", (o, kind) => {
    expect(classify(msg(o as never))).toBe(kind);
  });
});

const part = (mimeType: string, data: string) => ({
  mimeType,
  body: { data: Buffer.from(data).toString("base64url") },
});
const gmailMessage = (o: {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  text?: string;
  html?: string;
  headers?: Record<string, string>;
  at?: number;
}): GmailMessage => ({
  id: o.id,
  threadId: o.threadId,
  internalDate: String(o.at ?? Date.parse("2027-01-05T07:00:00Z")),
  payload: {
    mimeType: "multipart/alternative",
    headers: [
      { name: "From", value: o.from },
      { name: "Subject", value: o.subject },
      ...Object.entries(o.headers ?? {}).map(([name, value]) => ({ name, value })),
    ],
    parts: [
      ...(o.text !== undefined ? [part("text/plain", o.text)] : []),
      ...(o.html !== undefined ? [part("text/html", o.html)] : []),
    ],
  },
});

describe("reading a Gmail message", () => {
  it("takes the sender, subject and plain text, or the HTML as text", () => {
    const p = parseGmail(
      gmailMessage({
        id: "1",
        threadId: "t",
        from: "Priya S <Priya@Oak.example>",
        subject: "Re: hi",
        text: "Yes",
        html: "<p>Yes</p>",
      }),
    );
    expect(p).toMatchObject({ fromEmail: "priya@oak.example", subject: "Re: hi", text: "Yes" });
    const h = parseGmail(
      gmailMessage({
        id: "2",
        threadId: "t",
        from: "a@b.example",
        subject: "x",
        html: "<div>Yes &amp; thanks<br>Priya</div>",
      }),
    );
    expect(h.text.trim()).toBe("Yes & thanks\nPriya");
  });
});

const KEY = randomBytes(32).toString("base64");
const { db, close } = createDb(env.DATABASE_URL, { max: 2 });
const tag = randomBytes(4).toString("hex");
let workspaceId = "";
let mailboxId = "";
let campaignId = "";
const sent: Record<string, { message: string; campaignLead: string; lead: string; contact: string; email: string }> =
  {};

class FakeInbox implements MailReader {
  messages: GmailMessage[] = [];
  queries: string[] = [];
  fail: Error | null = null;
  async list({ query }: { query: string }) {
    if (this.fail) throw this.fail;
    this.queries.push(query);
    return this.messages.map((m) => m.id).reverse();
  }
  async get({ id }: { id: string }) {
    return this.messages.find((m) => m.id === id)!;
  }
}

async function sentTo(name: string, thread: string) {
  const [c] = await db
    .insert(schema.companies)
    .values({ workspaceId, name, domain: `${name.toLowerCase()}-${tag}.example`, country: "IN", platform: "shopify" })
    .returning();
  const [l] = await db
    .insert(schema.leads)
    .values({ workspaceId, companyId: c!.id, status: "in_sequence" })
    .returning();
  const email = `priya@${c!.domain}`;
  const [p] = await db
    .insert(schema.contacts)
    .values({
      workspaceId,
      companyId: c!.id,
      name: "Priya",
      email,
      emailStatus: "valid",
      lawfulBasis: "legitimate_interest",
    })
    .returning();
  const [cl] = await db
    .insert(schema.campaignLeads)
    .values({ workspaceId, campaignId, companyId: c!.id, leadId: l!.id, position: 1, score: 90, status: "in_sequence" })
    .returning();
  const [m] = await db
    .insert(schema.messages)
    .values({
      workspaceId,
      campaignId,
      campaignLeadId: cl!.id,
      companyId: c!.id,
      contactId: p!.id,
      step: 0,
      status: "sent",
      subject: `Sofas at ${name}`,
      body: "Hi",
      model: "template-v1",
      mailboxId,
      sentAt: new Date("2027-01-05T06:00:00Z"),
      providerMessageId: `gm-${name}`,
      providerThreadId: thread,
      rfcMessageId: `<${name.toLowerCase()}.1@xyratek.example>`,
    })
    .returning();
  sent[name] = { message: m!.id, campaignLead: cl!.id, lead: l!.id, contact: p!.id, email };
}

beforeAll(async () => {
  const [w] = await db
    .insert(schema.workspaces)
    .values({ name: "Reply test", slug: `reply-test-${tag}` })
    .returning();
  workspaceId = w!.id;
  const [mb] = await db
    .insert(schema.mailboxes)
    .values({
      workspaceId,
      email: "kishore@xyratek.example",
      displayName: "Kishore",
      refreshTokenEnc: encryptSecret("token", KEY),
      inboxCheckedAt: new Date("2027-01-05T06:00:00Z"),
    })
    .returning();
  mailboxId = mb!.id;
  const [k] = await db
    .insert(schema.campaigns)
    .values({
      workspaceId,
      name: "Furniture",
      offer: "configurator",
      countries: ["IN"],
      tiers: ["A"],
      steps: DEFAULT_STEPS.configurator,
      status: "active",
    })
    .returning();
  campaignId = k!.id;
  await sentTo("Oak", "th-oak");
  await sentTo("Teak", "th-teak");
  await sentTo("Pine", "th-pine");
  await sentTo("Ash", "th-ash");
});

afterAll(async () => {
  await db.transaction(async (tx) => {
    await tx.execute(sql`ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_or_delete`);
    await tx.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
    await tx.execute(sql`ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_or_delete`);
  });
  await close();
});

const inbox = new FakeInbox();
const NOW = () => new Date("2027-01-05T08:00:00Z");
const one = async <T>(q: Promise<T[]>) => (await q)[0]!;

describe("the inbox sweep", () => {
  it("keeps only emails in our threads, and sorts each one", async () => {
    inbox.messages = [
      gmailMessage({
        id: "r1",
        threadId: "th-oak",
        from: "Priya <priya@oak.example>",
        subject: "Re: Sofas at Oak",
        text: "Interesting! Can we talk Thursday?\n\nOn Tue, 5 Jan 2027 Kishore wrote:\n> Hi",
      }),
      gmailMessage({
        id: "r2",
        threadId: "th-teak",
        from: "Priya <priya@teak.example>",
        subject: "Re: Sofas at Teak",
        text: "No",
      }),
      // Gmail sometimes puts a bounce in a thread of its own; it quotes our Message-ID.
      gmailMessage({
        id: "r3",
        threadId: "th-bounce",
        from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>",
        subject: "Delivery Status Notification (Failure)",
        text: "Address not found.\nMessage-ID: <pine.1@xyratek.example>",
      }),
      gmailMessage({
        id: "r4",
        threadId: "th-ash",
        from: "Priya <priya@ash.example>",
        subject: "Automatic reply: Sofas at Ash",
        text: "Away",
        headers: { "Auto-Submitted": "auto-replied" },
      }),
      gmailMessage({
        id: "x1",
        threadId: "th-other",
        from: "Friend <friend@elsewhere.example>",
        subject: "Lunch?",
        text: "Lunch on Friday?",
      }),
    ];
    expect(await inboxSweep(db, inbox, { tokenKey: KEY, now: NOW, onlyWorkspaces: [workspaceId] })).toEqual({
      reply: 1,
      auto_reply: 1,
      bounce: 1,
      opt_out: 1,
    });
    expect(inbox.queries[0]).toBe(`after:${Date.parse("2027-01-05T05:50:00Z") / 1000} -from:me`);

    const stored = await db.select().from(schema.replies).where(eq(schema.replies.workspaceId, workspaceId));
    expect(stored.map((r) => [r.providerMessageId, r.kind]).sort()).toEqual([
      ["r1", "reply"],
      ["r2", "opt_out"],
      ["r3", "bounce"],
      ["r4", "auto_reply"],
    ]);
    expect(JSON.stringify(stored)).not.toContain("Lunch");
    expect(stored.find((r) => r.providerMessageId === "r1")!.bodyText).toBe("Interesting! Can we talk Thursday?");
  });

  it("stops the brand's emails on a reply, opt-out or bounce, and not on an out-of-office", async () => {
    const status = async (name: string) =>
      (await one(db.select().from(schema.campaignLeads).where(eq(schema.campaignLeads.id, sent[name]!.campaignLead))))
        .status;
    const lead = async (name: string) =>
      (await one(db.select().from(schema.leads).where(eq(schema.leads.id, sent[name]!.lead)))).status;
    expect([await status("Oak"), await lead("Oak")]).toEqual(["finished", "replied"]);
    expect([await status("Teak"), await lead("Teak")]).toEqual(["finished", "closed"]);
    expect(await status("Pine")).toBe("finished");
    expect(await status("Ash")).toBe("in_sequence");

    const suppressed = await db
      .select()
      .from(schema.suppressions)
      .where(and(eq(schema.suppressions.workspaceId, workspaceId), eq(schema.suppressions.value, sent.Teak!.email)));
    expect(suppressed).toHaveLength(1);
    const pine = await one(db.select().from(schema.messages).where(eq(schema.messages.id, sent.Pine!.message)));
    expect(pine.status).toBe("bounced");
    const contact = await one(db.select().from(schema.contacts).where(eq(schema.contacts.id, sent.Pine!.contact)));
    expect(contact.emailStatus).toBe("invalid");
    const optOut = await one(db.select().from(schema.replies).where(eq(schema.replies.providerMessageId, "r2")));
    expect(optOut.sortedAs).toBe("opt_out");
  });

  it("does not store anything twice, and remembers how far it read", async () => {
    await inboxSweep(db, inbox, { tokenKey: KEY, now: NOW, onlyWorkspaces: [workspaceId] });
    expect(await db.select().from(schema.replies).where(eq(schema.replies.workspaceId, workspaceId))).toHaveLength(4);
    const mb = await one(db.select().from(schema.mailboxes).where(eq(schema.mailboxes.id, mailboxId)));
    expect(mb.inboxCheckedAt?.toISOString()).toBe(NOW().toISOString());
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.workspaceId, workspaceId));
    expect(log.map((e) => e.action).sort()).toEqual(["message.bounced", "reply.opt_out", "reply.received"]);
    expect(JSON.stringify(log)).not.toMatch(/Thursday|priya@/);
  });

  it("marks the mailbox for reconnecting when Google removes access", async () => {
    inbox.fail = new MailboxAuthError("revoked");
    await inboxSweep(db, inbox, { tokenKey: KEY, now: NOW, onlyWorkspaces: [workspaceId] });
    const mb = await one(db.select().from(schema.mailboxes).where(eq(schema.mailboxes.id, mailboxId)));
    expect(mb).toMatchObject({ status: "error", lastError: expect.stringMatching(/Reconnect it/) });
  });
});
