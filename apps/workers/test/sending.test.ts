// The sender: the email as built, and full sweeps against the database with a fake Gmail: one email per
// mailbox per sweep, the gap between emails, the daily limit, the kill switch and sending hours, never sending
// twice, and what happens when Gmail or Google refuses.
import { randomBytes } from "node:crypto";
import { createDb, DEFAULT_STEPS, EMAIL_FOOTER, encryptSecret, fillTemplate, schema } from "@xyratek/db";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "../src/env.js";
import { sendSweep } from "../src/jobs/send-sweep.js";
import { MailboxAuthError, type MailTransport, SendRejected } from "../src/sending/gmail.js";
import { buildMime } from "../src/sending/mime.js";

describe("the email as built", () => {
  const raw = buildMime({
    from: { name: "Kishore", email: "kishore@xyratek.example" },
    to: { name: "Priya\r\nBcc: spy@evil.example", email: "priya@oak.example" },
    subject: "Sofas at Oakline — 14 fabrics\r\nBcc: spy@evil.example",
    body: "Hi Priya,\n\nLine two.",
    messageId: "<abc@xyratek.example>",
    date: new Date("2027-01-05T06:00:00Z"),
  });
  const [head, body] = raw.split("\r\n\r\n");

  it("has the headers a real email needs, and lets people stop emails", () => {
    expect(head).toContain('From: "Kishore" <kishore@xyratek.example>');
    expect(head).toContain("Message-ID: <abc@xyratek.example>");
    expect(head).toContain("List-Unsubscribe: <mailto:kishore@xyratek.example?subject=unsubscribe>");
    expect(head).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(head).toContain("Date: Tue, 05 Jan 2027 06:00:00 +0000");
  });

  it("cannot be made to add a header, and encodes non-English text", () => {
    expect(head!.split("\r\n").filter((l) => l.startsWith("Bcc"))).toEqual([]);
    expect(head).toMatch(/^Subject: =\?UTF-8\?B\?/m);
    const subject = head!.match(/^Subject: =\?UTF-8\?B\?(.+)\?=$/m)![1]!;
    expect(Buffer.from(subject, "base64").toString("utf8")).toBe("Sofas at Oakline — 14 fabrics Bcc: spy@evil.example");
    expect(Buffer.from(body!.replace(/\r\n/g, ""), "base64").toString("utf8")).toBe("Hi Priya,\r\n\r\nLine two.");
  });
});

const KEY = randomBytes(32).toString("base64");
const { db, close } = createDb(env.DATABASE_URL, { max: 2 });
const tag = randomBytes(4).toString("hex");
let workspaceId = "";
let campaignId = "";
let mailboxId = "";
const msg: Record<string, string> = {};
// Tuesday 2027-01-05 11:30 India time.
const T0 = new Date("2027-01-05T06:00:00Z");
const at = (minutes: number) => () => new Date(T0.getTime() + minutes * 60_000);

class FakeGmail implements MailTransport {
  sent: { refreshToken: string; raw: string }[] = [];
  fail: Error | null = null;
  async send(o: { refreshToken: string; raw: string }) {
    if (this.fail) throw this.fail;
    this.sent.push(o);
    return { id: `gm-${this.sent.length}`, threadId: `th-${this.sent.length}` };
  }
}
let gmail: FakeGmail;
const opts = (now: () => Date, dailyLimit = 15) => ({
  dailyLimit,
  gapMinutes: 4,
  tokenKey: KEY,
  now,
  onlyWorkspaces: [workspaceId],
});

async function brand(name: string, position: number) {
  const [c] = await db
    .insert(schema.companies)
    .values({ workspaceId, name, domain: `${name.toLowerCase()}-${tag}.example`, country: "IN", platform: "shopify" })
    .returning();
  const [l] = await db.insert(schema.leads).values({ workspaceId, companyId: c!.id, status: "approved" }).returning();
  const [p] = await db
    .insert(schema.contacts)
    .values({
      workspaceId,
      companyId: c!.id,
      name: `Priya ${name}`,
      email: `priya@${c!.domain}`,
      emailStatus: "valid",
      lawfulBasis: "legitimate_interest",
    })
    .returning();
  const [cl] = await db
    .insert(schema.campaignLeads)
    .values({ workspaceId, campaignId, companyId: c!.id, leadId: l!.id, position, score: 90 })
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
      status: "approved",
      subject: `Sofas at ${name}`,
      body: fillTemplate(`Hi {first_name},\n\n{brand} sells sofas.${EMAIL_FOOTER}`, {
        firstName: "Priya",
        brand: name,
        senderName: "Kishore",
      }),
      model: "template-v1",
    })
    .returning();
  msg[name] = m!.id;
}

beforeAll(async () => {
  const [w] = await db
    .insert(schema.workspaces)
    .values({ name: "Send test", slug: `send-test-${tag}` })
    .returning();
  workspaceId = w!.id;
  await db.insert(schema.countryApprovals).values({ workspaceId, country: "IN", note: "Checked by the test" });
  const [mb] = await db
    .insert(schema.mailboxes)
    .values({
      workspaceId,
      email: "kishore@xyratek.example",
      displayName: "Kishore",
      refreshTokenEnc: encryptSecret("refresh-token-1", KEY),
      dailyLimit: 2,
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
      startedAt: T0,
    })
    .returning();
  campaignId = k!.id;
  await brand("Oak", 1);
  await brand("Teak", 2);
  await brand("Pine", 3);
});

beforeEach(() => {
  gmail = new FakeGmail();
});

afterAll(async () => {
  await db.transaction(async (tx) => {
    await tx.execute(sql`ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_or_delete`);
    await tx.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
    await tx.execute(sql`ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_or_delete`);
  });
  await close();
});

const message = async (name: string) =>
  (await db.select().from(schema.messages).where(eq(schema.messages.id, msg[name]!)))[0]!;
const mailbox = async () => (await db.select().from(schema.mailboxes).where(eq(schema.mailboxes.id, mailboxId)))[0]!;

describe("sending", () => {
  it("sends nothing outside sending hours or while paused", async () => {
    await sendSweep(
      db,
      gmail,
      opts(() => new Date("2027-01-05T14:00:00Z")),
    );
    await db.update(schema.workspaces).set({ sendingPausedAt: T0 }).where(eq(schema.workspaces.id, workspaceId));
    await sendSweep(db, gmail, opts(at(0)));
    await db.update(schema.workspaces).set({ sendingPausedAt: null }).where(eq(schema.workspaces.id, workspaceId));
    expect(gmail.sent).toEqual([]);
  });

  it("sends the first brand's email, with the mailbox's own token, and records it", async () => {
    expect(await sendSweep(db, gmail, opts(at(0)))).toMatchObject({ sent: 1 });
    expect(gmail.sent).toHaveLength(1);
    expect(gmail.sent[0]!.refreshToken).toBe("refresh-token-1");
    expect(gmail.sent[0]!.raw).toContain(`To: "Priya Oak" <priya@oak-${tag}.example>`);
    const m = await message("Oak");
    expect(m).toMatchObject({ status: "sent", providerMessageId: "gm-1", providerThreadId: "th-1", mailboxId });
    expect(m.rfcMessageId).toMatch(/^<.+@xyratek\.example>$/);
    const [cl] = await db.select().from(schema.campaignLeads).where(eq(schema.campaignLeads.id, m.campaignLeadId));
    expect(cl!.status).toBe("in_sequence");
    const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, cl!.leadId));
    expect(lead!.status).toBe("in_sequence");
    expect((await mailbox()).lastSentAt?.toISOString()).toBe(T0.toISOString());
  });

  it("waits a few minutes before the next email, and never sends one twice", async () => {
    await sendSweep(db, gmail, opts(at(1)));
    expect(gmail.sent).toEqual([]);
    await sendSweep(db, gmail, opts(at(5)));
    expect(gmail.sent).toHaveLength(1);
    expect(gmail.sent[0]!.raw).toContain(`priya@teak-${tag}.example`);
  });

  it("stops at the mailbox's daily limit", async () => {
    await sendSweep(db, gmail, opts(at(10)));
    expect(gmail.sent).toEqual([]);
    expect((await message("Pine")).status).toBe("approved");
  });

  it("puts the email back and marks the mailbox when Google removes access", async () => {
    await db.update(schema.mailboxes).set({ dailyLimit: 10 }).where(eq(schema.mailboxes.id, mailboxId));
    gmail.fail = new MailboxAuthError("revoked");
    await sendSweep(db, gmail, opts(at(15)));
    expect(await message("Pine")).toMatchObject({ status: "approved", sentAt: null, mailboxId: null });
    expect(await mailbox()).toMatchObject({
      status: "error",
      lastError: expect.stringMatching(/reconnect it in Settings/),
    });
    // A mailbox in error sends nothing until it is reconnected.
    gmail.fail = null;
    await sendSweep(db, gmail, opts(at(20)));
    expect(gmail.sent).toEqual([]);
  });

  it("keeps an email Gmail will not take out of the queue, and says why", async () => {
    await db.update(schema.mailboxes).set({ status: "connected" }).where(eq(schema.mailboxes.id, mailboxId));
    gmail.fail = new SendRejected("Invalid To header");
    await sendSweep(db, gmail, opts(at(25)));
    const m = await message("Pine");
    expect(m.status).toBe("bounced");
    expect(m.warnings.at(-1)).toBe("Gmail refused it: Invalid To header");
    const failed = await db
      .select()
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.workspaceId, workspaceId), eq(schema.auditLog.action, "message.send_failed")));
    expect(failed).toHaveLength(2);
    expect(JSON.stringify(failed)).not.toMatch(/refresh-token|priya@/);
  });

  it("sends a test email to the mailbox itself only, once, and not while sending is paused", async () => {
    gmail.fail = null;
    await db
      .update(schema.mailboxes)
      .set({ status: "connected", testRequestedAt: at(30)() })
      .where(eq(schema.mailboxes.id, mailboxId));
    await db.update(schema.workspaces).set({ sendingPausedAt: T0 }).where(eq(schema.workspaces.id, workspaceId));
    await sendSweep(db, gmail, opts(at(31)));
    expect(gmail.sent).toEqual([]);
    await db.update(schema.workspaces).set({ sendingPausedAt: null }).where(eq(schema.workspaces.id, workspaceId));

    await sendSweep(db, gmail, opts(at(32)));
    expect(gmail.sent).toHaveLength(1);
    const raw = gmail.sent[0]!.raw;
    expect(raw).toContain('From: "Kishore" <kishore@xyratek.example>');
    expect(raw).toContain('To: "Kishore" <kishore@xyratek.example>');
    expect(raw).toContain("Subject: Xyratek test email");
    expect(raw).not.toMatch(/priya@/);
    expect((await mailbox()).testSentAt?.toISOString()).toBe(at(32)().toISOString());

    // Done: the next sweep goes back to normal work, and no second test goes out.
    await sendSweep(db, gmail, opts(at(40)));
    expect(gmail.sent.filter((x) => x.raw.includes("Xyratek test email"))).toHaveLength(1);
  });
});
