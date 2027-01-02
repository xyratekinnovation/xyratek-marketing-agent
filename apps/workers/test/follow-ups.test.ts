// Follow-ups (PR 24b), end to end with a fake Gmail: drafted about a day before they are due and only after the
// earlier emails went out; written for the same person with the thread's subject, and without showing the AI
// anyone; sent from the same mailbox as a reply in the same thread; the brand is done after the last email; and a
// reply cancels every follow-up not yet sent.
import { randomBytes } from "node:crypto";
import { ModelGateway, type Provider } from "@xyratek/ai";
import { createDb, DEFAULT_STEPS, EMAIL_FOOTER, encryptSecret, fillTemplate, schema } from "@xyratek/db";
import type { Queue } from "bullmq";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDraft, type DraftInput, templateDraft } from "../src/drafting/draft.js";
import { env } from "../src/env.js";
import { draftMessage } from "../src/jobs/draft-message.js";
import { draftSweep } from "../src/jobs/draft-sweep.js";
import { inboxSweep } from "../src/jobs/inbox-sweep.js";
import { sendSweep } from "../src/jobs/send-sweep.js";
import type { GmailMessage } from "../src/replies/gmail-message.js";
import type { MailReader, MailTransport } from "../src/sending/gmail.js";

const KEY = randomBytes(32).toString("base64");
const { db, close } = createDb(env.DATABASE_URL, { max: 2 });
const tag = randomBytes(4).toString("hex");
let workspaceId = "";
let campaignId = "";
let mailboxId = "";
let otherMailboxId = "";
const lead: Record<string, { campaignLead: string; first: string; company: string }> = {};

// Tuesday 2027-01-05 11:30 India time; the first emails went out then. Step 1 is due on day 4, step 2 on day 9.
const T0 = new Date("2027-01-05T06:00:00Z");
const day = (d: number, hours = 0) => new Date(T0.getTime() + (d * 24 + hours) * 3600_000);

class FakeGmail implements MailTransport, MailReader {
  sent: { from: string; raw: string; threadId?: string }[] = [];
  inbox: GmailMessage[] = [];
  constructor(private readonly token: string) {}
  async send(o: { refreshToken: string; raw: string; threadId?: string }) {
    this.sent.push({ from: o.refreshToken, raw: o.raw, threadId: o.threadId });
    return { id: `gm-${this.token}-${this.sent.length}`, threadId: o.threadId ?? `th-new-${this.sent.length}` };
  }
  async list() {
    return this.inbox.map((m) => m.id);
  }
  async get({ id }: { id: string }) {
    return this.inbox.find((m) => m.id === id)!;
  }
}

const jobs: { name: string; data: { campaignLeadId: string; step: number } }[] = [];
const queue = {
  add: async (name: string, data: { campaignLeadId: string; step: number }) => void jobs.push({ name, data }),
} as unknown as Queue;
const sweep = async (now: Date) => {
  jobs.length = 0;
  await draftSweep(db, queue, 10, now);
  return jobs.map(
    (j) => `${Object.keys(lead).find((k) => lead[k]!.campaignLead === j.data.campaignLeadId)}:${j.data.step}`,
  );
};

async function brandEmailed(name: string, mailbox: string) {
  const [c] = await db
    .insert(schema.companies)
    .values({ workspaceId, name, domain: `${name.toLowerCase()}-${tag}.example`, country: "IN", platform: "shopify" })
    .returning();
  await db.insert(schema.signals).values([
    {
      workspaceId,
      companyId: c!.id,
      label: `${name} sofas in 14 fabrics`,
      sourceUrl: `https://${c!.domain}/sofa`,
      seenAt: new Date(),
      supports: ["configurator"],
    },
    {
      workspaceId,
      companyId: c!.id,
      label: "Beds in 6 finishes",
      sourceUrl: `https://${c!.domain}/beds`,
      seenAt: new Date(),
      supports: ["configurator"],
    },
  ]);
  const [l] = await db
    .insert(schema.leads)
    .values({ workspaceId, companyId: c!.id, status: "in_sequence" })
    .returning();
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
  // A second person at the brand, ranked higher: a follow-up must still go to Priya, who got the first email.
  await db.insert(schema.contacts).values({
    workspaceId,
    companyId: c!.id,
    name: `Arjun ${name}`,
    title: "Founder",
    email: `arjun@${c!.domain}`,
    emailStatus: "valid",
    lawfulBasis: "legitimate_interest",
  });
  const [cl] = await db
    .insert(schema.campaignLeads)
    .values({ workspaceId, campaignId, companyId: c!.id, leadId: l!.id, position: 1, score: 90, status: "in_sequence" })
    .returning();
  const subjectTemplate = "Sofas at {brand}";
  const bodyTemplate = `Hi {first_name},\n\n{brand} sells sofas in 14 fabrics.${EMAIL_FOOTER}`;
  const values = { firstName: "Priya", brand: name, senderName: "Kishore" };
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
      subjectTemplate,
      bodyTemplate,
      subject: fillTemplate(subjectTemplate, values),
      body: fillTemplate(bodyTemplate, values),
      model: "template-v1",
      sentAt: T0,
      mailboxId: mailbox,
      providerMessageId: `first-${name}`,
      providerThreadId: `thread-${name}`,
      rfcMessageId: `<first-${name}@xyratek.example>`,
    })
    .returning();
  lead[name] = { campaignLead: cl!.id, first: m!.id, company: c!.id };
}

const messagesOf = (name: string) =>
  db
    .select()
    .from(schema.messages)
    .where(eq(schema.messages.campaignLeadId, lead[name]!.campaignLead))
    .orderBy(schema.messages.step);
const approve = (id: string) =>
  db.update(schema.messages).set({ status: "approved", reviewedAt: new Date() }).where(eq(schema.messages.id, id));
const clStatus = async (name: string) =>
  (await db.select().from(schema.campaignLeads).where(eq(schema.campaignLeads.id, lead[name]!.campaignLead)))[0]!
    .status;
const opts = (now: Date) => ({
  dailyLimit: 15,
  gapMinutes: 4,
  tokenKey: KEY,
  now: () => now,
  onlyWorkspaces: [workspaceId],
});

beforeAll(async () => {
  const [w] = await db
    .insert(schema.workspaces)
    .values({ name: "Follow-up test", slug: `follow-up-test-${tag}` })
    .returning();
  workspaceId = w!.id;
  await db.insert(schema.countryApprovals).values({ workspaceId, country: "IN", note: "Checked by the test" });
  const mailboxes = await db
    .insert(schema.mailboxes)
    .values([
      {
        workspaceId,
        email: "kishore@xyratek.example",
        displayName: "Kishore",
        refreshTokenEnc: encryptSecret("token-kishore", KEY),
      },
      {
        workspaceId,
        email: "sales@xyratek.example",
        displayName: "Sales",
        refreshTokenEnc: encryptSecret("token-sales", KEY),
      },
    ])
    .returning();
  mailboxId = mailboxes[0]!.id;
  otherMailboxId = mailboxes[1]!.id;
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
  await brandEmailed("Oak", mailboxId);
  await brandEmailed("Teak", mailboxId);
});

afterAll(async () => {
  await db.transaction(async (tx) => {
    await tx.execute(sql`ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_or_delete`);
    await tx.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
    await tx.execute(sql`ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_or_delete`);
  });
  await close();
});

describe("the follow-up as written", () => {
  const input: DraftInput = {
    brand: "Oak",
    country: "IN",
    category: "Furniture",
    platform: "shopify",
    researchSummary: null,
    findings: [
      { ref: "F1", signalId: "s1", label: "Oak sofas in 14 fabrics", detail: "", sourceUrl: "https://oak.example" },
      { ref: "F2", signalId: "s2", label: "Beds in 6 finishes", detail: "", sourceUrl: "https://oak.example/b" },
    ],
    angle: null,
    offerName: "3D configurator",
    pitch: "",
    proofPoints: [],
    stepGoal: "Follow-up",
    followUp: {
      number: 1,
      last: false,
      subject: "Re: Sofas at {brand}",
      earlier: ["Hi {first_name}"],
      usedRefs: ["F1"],
    },
  };

  it("keeps the thread's subject and brings a finding the first email did not use", () => {
    const d = templateDraft(input, "configurator");
    expect(d.subject).toBe("Re: Sofas at {brand}");
    expect(d.body).toContain("Beds in 6 finishes");
    expect(d.cites).toEqual(["F2"]);
    const last = templateDraft({ ...input, followUp: { ...input.followUp!, last: true } }, "configurator");
    expect(last.body).toMatch(/I won't write again/);
  });

  it("ignores any subject the AI suggests", () => {
    const d = checkDraft(
      JSON.stringify({
        subject: "URGENT!!",
        body: "Hi {first_name},\n\n{brand} also sells beds in 6 finishes, and each finish is hard to judge from a photo. Would a short example for one of them help?",
        cites: ["F2"],
      }),
      input,
    );
    expect(d.subject).toBe("Re: Sofas at {brand}");
    expect(d.warnings).toEqual([]);
  });
});

describe("follow-ups", () => {
  it("are not drafted until about a day before they are due", async () => {
    expect(await sweep(day(2))).toEqual([]);
    expect((await sweep(day(3, 1))).sort()).toEqual(["Oak:1", "Teak:1"]);
  });

  it("go to the person who got the first email, in its thread, and the AI never sees them", async () => {
    const prompts: string[] = [];
    const provider: Provider = {
      name: "gemini",
      trainsOnInputs: true,
      free: true,
      complete: async (req) => {
        prompts.push(req.system + JSON.stringify(req.messages));
        return {
          text: JSON.stringify({
            body: "Hi {first_name},\n\n{brand} also sells beds in 6 finishes, another range shoppers like to try before buying. Would a short example for one of them help?",
            cites: ["F2"],
          }),
          stopReason: "stop",
          usage: { inputTokens: 500, outputTokens: 80, cacheReadTokens: 0, cacheWriteTokens: 0 },
        };
      },
    };
    const gateway = new ModelGateway({
      providers: { gemini: provider },
      store: { record: async () => {}, monthToDateMicroUsd: async () => 0 },
      monthlyBudgetUsd: 5,
    });
    expect(
      await draftMessage(db, gateway, { workspaceId, campaignLeadId: lead.Oak!.campaignLead, step: 1 }),
    ).toMatchObject({ status: "drafted", ai: true });
    await draftMessage(db, null, { workspaceId, campaignLeadId: lead.Teak!.campaignLead, step: 1 });

    const [first, follow] = await messagesOf("Oak");
    expect(follow).toMatchObject({
      step: 1,
      status: "drafted",
      contactId: first!.contactId,
      subject: "Re: Sofas at Oak",
    });
    expect(follow!.body).toMatch(/^Hi Priya,/);
    expect(follow!.body).toContain(EMAIL_FOOTER.trim().split("\n").at(-1)!);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("Earlier email 1");
    expect(prompts[0]).not.toMatch(/Priya|Arjun|priya@|arjun@|Kishore/);
    expect((await messagesOf("Teak"))[1]).toMatchObject({ subject: "Re: Sofas at Teak", model: "template-v1" });
  });

  it("are not drafted again while one waits for review", async () => {
    expect(await sweep(day(8, 1))).toEqual([]);
  });

  it("go out only when due, from the same mailbox, as a reply in the same thread", async () => {
    const [, oak1] = await messagesOf("Oak");
    const [, teak1] = await messagesOf("Teak");
    await approve(oak1!.id);
    await approve(teak1!.id);
    // Teak's first email came from the other mailbox: only that mailbox may send its follow-up.
    await db.update(schema.messages).set({ mailboxId: otherMailboxId }).where(eq(schema.messages.id, lead.Teak!.first));

    const gmail = new FakeGmail("a");
    await sendSweep(db, gmail, opts(day(3, 1))); // a day early
    expect(gmail.sent).toEqual([]);

    await sendSweep(db, gmail, opts(day(4, 1)));
    await sendSweep(db, gmail, opts(day(4, 2)));
    const byMailbox = gmail.sent.map((s) => [s.from, s.threadId]);
    expect(byMailbox.sort()).toEqual([
      ["token-kishore", "thread-Oak"],
      ["token-sales", "thread-Teak"],
    ]);
    const oakRaw = gmail.sent.find((s) => s.threadId === "thread-Oak")!.raw;
    expect(oakRaw).toContain("In-Reply-To: <first-Oak@xyratek.example>");
    expect(oakRaw).toContain("References: <first-Oak@xyratek.example>");
    expect(oakRaw).toContain("Subject: Re: Sofas at Oak");
    expect((await messagesOf("Oak"))[1]).toMatchObject({ status: "sent", providerThreadId: "thread-Oak" });
    expect(await clStatus("Oak")).toBe("in_sequence");
  });

  it("finish the brand after the last email", async () => {
    expect(await sweep(day(8, 1))).toEqual(expect.arrayContaining(["Oak:2", "Teak:2"]));
    await draftMessage(db, null, { workspaceId, campaignLeadId: lead.Oak!.campaignLead, step: 2 });
    const oak2 = (await messagesOf("Oak"))[2]!;
    expect(oak2.body).toMatch(/I won't write again/);
    await approve(oak2.id);
    const gmail = new FakeGmail("b");
    await sendSweep(db, gmail, opts(day(9, 1)));
    expect(gmail.sent[0]!.raw).toContain(
      "References: <first-Oak@xyratek.example> " + (await messagesOf("Oak"))[1]!.rfcMessageId,
    );
    expect(await clStatus("Oak")).toBe("finished");
    expect(await sweep(day(12))).not.toContain("Oak:2");
  });

  it("are cancelled when the brand replies first", async () => {
    await draftMessage(db, null, { workspaceId, campaignLeadId: lead.Teak!.campaignLead, step: 2 });
    const teak2 = (await messagesOf("Teak"))[2]!;
    expect(teak2.status).toBe("drafted");
    const gmail = new FakeGmail("c");
    gmail.inbox = [
      {
        id: "in-1",
        threadId: "thread-Teak",
        internalDate: String(day(6).getTime()),
        payload: {
          mimeType: "text/plain",
          headers: [
            { name: "From", value: `Priya <priya@teak-${tag}.example>` },
            { name: "Subject", value: "Re: Sofas at Teak" },
          ],
          body: { data: Buffer.from("Yes, send the example please.").toString("base64url") },
        },
      } as GmailMessage,
    ];
    await inboxSweep(db, gmail, { tokenKey: KEY, now: () => day(6), onlyWorkspaces: [workspaceId] });
    const cancelled = (await messagesOf("Teak"))[2]!;
    expect(cancelled.status).toBe("skipped");
    expect(cancelled.warnings.at(-1)).toMatch(/replied before this follow-up/);
    expect(await clStatus("Teak")).toBe("finished");
    const waiting = await db
      .select()
      .from(schema.messages)
      .where(and(eq(schema.messages.campaignId, campaignId), eq(schema.messages.status, "drafted")));
    expect(waiting).toEqual([]);
  });
});
