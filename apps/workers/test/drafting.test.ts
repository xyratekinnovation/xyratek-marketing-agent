// The drafting agent: the checks on an AI draft, filling in names, choosing the contact, the sweep's two-day
// limit, and full runs with and without a (fake) AI, including what the AI is and is not shown.
import { randomBytes } from "node:crypto";
import { type CallRecord, ModelGateway, type Provider } from "@xyratek/ai";
import { createDb, DEFAULT_STEPS, fillTemplate, firstNameOf, schema, unknownPlaceholders } from "@xyratek/db";
import { Queue } from "bullmq";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { redis } from "../src/connections.js";
import { checkDraft, type DraftInput, DraftRejected, templateDraft } from "../src/drafting/draft.js";
import { env } from "../src/env.js";
import { draftMessage } from "../src/jobs/draft-message.js";
import { draftSweep } from "../src/jobs/draft-sweep.js";

const input: DraftInput = {
  brand: "Oakline",
  country: "IN",
  category: "Furniture",
  platform: "shopify",
  researchSummary: "Oakline sells solid wood furniture online.",
  findings: [
    {
      ref: "F1",
      signalId: "s1",
      label: "455 products, about 11 variants each",
      detail: "",
      sourceUrl: "https://oak.example",
    },
    { ref: "F2", signalId: "s2", label: "Sofas in 14 fabrics", detail: "", sourceUrl: "https://oak.example/sofa" },
  ],
  angle: null,
  offerName: "3D product configurator",
  pitch: "Shoppers try every option in 3D.",
  proofPoints: ["Returns down 20% at a furniture client"],
  stepGoal: "Intro",
};
const answer = (o: Record<string, unknown>) =>
  JSON.stringify({
    subject: "Your sofa fabrics",
    body: "Hi {first_name},\n\nI saw {brand} offers sofas in 14 fabrics. A 3D configurator lets shoppers try each one before buying; a furniture client saw returns down 20%. Shoppers who can see the exact fabric order with more confidence, and your team answers fewer questions about colour. Would a short example for one sofa be useful?",
    cites: ["F2"],
    ...o,
  });

describe("checking an AI draft", () => {
  it("keeps a grounded draft", () => {
    const d = checkDraft(answer({}), input);
    expect(d.cites).toEqual(["F2"]);
    expect(d.warnings).toEqual([]);
  });

  it.each([
    [{ body: "Hi {first_name}, {company} looks great. 14 fabrics." }, /unknown placeholders: company/],
    [{ body: "Hi {first_name}, see www.xyratek.in for sofas in 14 fabrics." }, /link, email or phone/],
    [{ body: "Hi {first_name}, call +91 98765 43210 about 14 fabrics." }, /link, email or phone/],
    [
      { body: "Hi {first_name}, with 14 fabrics you could sell 5x more, 40% fewer returns." },
      /numbers not in the facts: 5, 40/,
    ],
    [{ cites: ["F9"] }, /cited none/],
    [{ subject: "" }, /empty/],
  ])("rejects a draft that could mislead (%#)", (o, reason) => {
    expect(() => checkDraft(answer(o), input)).toThrow(reason);
  });

  it("flags smaller things for the reviewer", () => {
    const d = checkDraft(answer({ subject: "Guaranteed results!", body: "Hello, 14 fabrics." }), input);
    expect(d.warnings.join(" ")).toMatch(/Short.*Does not open.*spam filters.*Exclamation/);
    expect(() => checkDraft("no json", input)).toThrow(DraftRejected);
  });

  it("writes a plain template from the best finding without AI, never opening with a gap", () => {
    const gap = {
      ref: "F0",
      signalId: "s0",
      label: "No 3D or AR viewer",
      detail: "",
      sourceUrl: "https://oak.example",
    };
    const tool = { ref: "F3", signalId: "s3", label: "Runs on Shopify", detail: "", sourceUrl: "https://oak.example" };
    const d = templateDraft({ ...input, findings: [gap, tool, ...input.findings] }, "configurator");
    expect(d.body).toContain("noticed this: 455 products, about 11 variants each.");
    expect(d.body).not.toContain("No 3D");
    expect(d.cites).toEqual(["F1"]);
    expect(templateDraft({ ...input, findings: [input.findings[1]!] }, "site3d").body).toContain(
      "noticed this: Sofas in 14 fabrics.",
    );
    expect(templateDraft({ ...input, findings: [gap] }, "configurator").warnings[0]).toMatch(/generic/);
    expect(unknownPlaceholders(d.subject + d.body)).toEqual([]);
  });
});

describe("filling in names", () => {
  it.each([
    ["priya sharma", "Priya"],
    ["Dr. R.", "there"],
    ["Dr. Priya Rao", "Priya"],
    ["info", "there"],
    ["", "there"],
    ["Zoë-Ann Hughes", "Zoë-Ann"],
  ])("greets %j as %j", (name, first) => expect(firstNameOf(name)).toBe(first));

  it("fills every placeholder", () => {
    expect(
      fillTemplate("Hi {first_name}, {brand}. {sender_name}", {
        firstName: "Priya",
        brand: "Oak",
        senderName: "Kishore",
      }),
    ).toBe("Hi Priya, Oak. Kishore");
  });
});

const { db, close } = createDb(env.DATABASE_URL, { max: 2 });
const connection = redis();
const tag = randomBytes(4).toString("hex");
const queue = new Queue(`draft-test-${tag}`, { connection, prefix: "xyratek-test" });
let workspaceId = "";
let campaignId = "";
const cl: Record<string, string> = {};
const leads: Record<string, string> = {};

async function brand(name: string, position: number, contacts: { name: string; title?: string; blocked?: boolean }[]) {
  const [c] = await db
    .insert(schema.companies)
    .values({
      workspaceId,
      name,
      domain: `${name.toLowerCase()}-${tag}.example`,
      country: "IN",
      category: "Furniture",
      platform: "shopify",
    })
    .returning();
  const [l] = await db.insert(schema.leads).values({ workspaceId, companyId: c!.id, status: "qualified" }).returning();
  await db.insert(schema.signals).values({
    workspaceId,
    companyId: c!.id,
    label: `${name} sofas in 14 fabrics`,
    sourceUrl: `https://${c!.domain}/sofa`,
    seenAt: new Date(),
    supports: ["configurator"],
  });
  for (const p of contacts) {
    await db.insert(schema.contacts).values({
      workspaceId,
      companyId: c!.id,
      name: p.name,
      title: p.title ?? null,
      email: `${p.name.split(" ")[0]!.toLowerCase()}@${c!.domain}`,
      lawfulBasis: p.blocked ? "blocked_consent_required" : "legitimate_interest",
    });
  }
  const [row] = await db
    .insert(schema.campaignLeads)
    .values({ workspaceId, campaignId, companyId: c!.id, leadId: l!.id, position, score: 80 })
    .returning();
  cl[name] = row!.id;
  leads[name] = l!.id;
}

beforeAll(async () => {
  const [w] = await db
    .insert(schema.workspaces)
    .values({ name: "Draft test", slug: `draft-test-${tag}` })
    .returning();
  workspaceId = w!.id;
  await db.insert(schema.services).values({
    workspaceId,
    name: "3D product configurator",
    offer: "configurator",
    pitch: "Shoppers try every option in 3D.",
    isLeadOffer: true,
  });
  const [k] = await db
    .insert(schema.campaigns)
    .values({
      workspaceId,
      name: "Furniture",
      offer: "configurator",
      countries: ["IN"],
      tiers: ["A", "B"],
      steps: DEFAULT_STEPS.configurator,
      dailyCap: 1,
    })
    .returning();
  campaignId = k!.id;
  await brand("Oak", 1, [
    { name: "Rahul Mehta", title: "Operations manager" },
    { name: "priya sharma", title: "Co-founder" },
  ]);
  await brand("Teak", 2, [{ name: "Sam Lee", blocked: true }]);
  await brand("Pine", 3, [{ name: "Ana Roy", title: "Founder" }]);
});

afterAll(async () => {
  await queue.obliterate({ force: true });
  await queue.close();
  await connection.quit();
  await db.transaction(async (tx) => {
    await tx.execute(sql`ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_or_delete`);
    await tx.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
    await tx.execute(sql`ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_or_delete`);
  });
  await close();
});

const waiting = async () =>
  (await queue.getJobs(["waiting"]))
    .filter((j) => j.data.workspaceId === workspaceId)
    .map((j) => j.data.campaignLeadId)
    .sort();
const message = async (name: string) =>
  (await db.select().from(schema.messages).where(eq(schema.messages.campaignLeadId, cl[name]!)))[0];

describe("drafting a campaign's first emails", () => {
  it("waits until someone asks, then keeps two days of drafts (twice the daily limit) queued", async () => {
    await draftSweep(db, queue, 5);
    expect(await waiting()).toEqual([]);
    await db.update(schema.campaigns).set({ draftsRequestedAt: new Date() }).where(eq(schema.campaigns.id, campaignId));
    await draftSweep(db, queue, 5);
    expect(await waiting()).toEqual([cl.Oak, cl.Teak].sort());
  });

  it("writes to the founder, fills in names and the footer, and moves the lead to Drafted (no AI)", async () => {
    expect(await draftMessage(db, null, { workspaceId, campaignLeadId: cl.Oak!, step: 0 })).toEqual({
      skipped: false,
      status: "drafted",
      ai: false,
    });
    const m = await message("Oak");
    expect(m).toMatchObject({ status: "drafted", model: "template-v1", subject: "A 3D view of your products" });
    expect(m!.body).toMatch(/^Hi Priya,\n\nI was looking at the Oak store and noticed this: Oak sofas in 14 fabrics\./);
    expect(m!.body).toMatch(/The Xyratek team\nXyratek Innovation, Coimbatore\n\nNot relevant\? Reply “no”/);
    expect(m!.bodyTemplate).toContain("Hi {first_name},");
    expect(m!.citations).toEqual([expect.objectContaining({ label: "Oak sofas in 14 fabrics" })]);
    const [contact] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, m!.contactId!));
    expect(contact!.title).toBe("Co-founder");
    const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, leads.Oak!));
    expect(lead!.status).toBe("drafted");
    expect((await draftMessage(db, null, { workspaceId, campaignLeadId: cl.Oak!, step: 0 })).skipped).toBe(true);
  });

  it("skips a brand with nobody we may email, and says why", async () => {
    await draftMessage(db, null, { workspaceId, campaignLeadId: cl.Teak!, step: 0 });
    const m = await message("Teak");
    expect(m).toMatchObject({ status: "skipped", contactId: null, body: "" });
    expect(m!.warnings[0]).toMatch(/No contact we may email/);
  });

  it("stops at the limit: one drafted email is two days at 1 a day only with the next one", async () => {
    await queue.obliterate({ force: true });
    await draftSweep(db, queue, 5);
    // Oak drafted (1 of 2); Teak skipped does not count; Pine is next.
    expect(await waiting()).toEqual([cl.Pine]);
  });

  it("uses an AI draft that passes the checks, and never shows the AI the person", async () => {
    const records: CallRecord[] = [];
    const prompts: string[] = [];
    const gatewayWith = (text: string) => {
      const provider: Provider = {
        name: "gemini",
        trainsOnInputs: true,
        free: true,
        complete: async (req) => {
          prompts.push(req.system + JSON.stringify(req.messages));
          return {
            text,
            stopReason: "stop",
            usage: { inputTokens: 700, outputTokens: 150, cacheReadTokens: 0, cacheWriteTokens: 0 },
          };
        },
      };
      return new ModelGateway({
        providers: { gemini: provider },
        store: { record: async (r) => void records.push(r), monthToDateMicroUsd: async () => 0 },
        monthlyBudgetUsd: 5,
      });
    };
    const good = JSON.stringify({
      subject: "Sofas at {brand}",
      body: "Hi {first_name},\n\n{brand} offers sofas in 14 fabrics, which is a lot to picture from photos. A 3D configurator lets shoppers try each fabric on the sofa before they buy, so they order with more confidence. Would it help if I sent a short example made for one of your sofas, so you can see it for yourself?",
      cites: ["F1"],
    });
    expect(await draftMessage(db, gatewayWith(good), { workspaceId, campaignLeadId: cl.Pine!, step: 0 })).toMatchObject(
      {
        ai: true,
      },
    );
    expect(records[0]).toMatchObject({ dataClass: "public", agent: "drafting" });
    expect(prompts[0]).toContain("Pine sofas in 14 fabrics");
    expect(prompts[0]).not.toMatch(/Ana|Roy|ana@|Founder\b/);
    const m = await message("Pine");
    expect(m!.model).toMatch(/^drafts-v1\+/);
    expect(m!.subject).toBe("Sofas at Pine");
    expect(m!.body).toMatch(/^Hi Ana,\n\nPine offers sofas in 14 fabrics/);

    // An AI draft with an invented number is set aside for the template.
    await db.delete(schema.messages).where(and(eq(schema.messages.campaignLeadId, cl.Pine!)));
    const made = JSON.stringify({
      subject: "x",
      body: "Hi {first_name}, sales up 300% with 14 fabrics.",
      cites: ["F1"],
    });
    await draftMessage(db, gatewayWith(made), { workspaceId, campaignLeadId: cl.Pine!, step: 0 });
    const t = await message("Pine");
    expect(t!.model).toBe("template-v1");
    expect(t!.warnings[0]).toMatch(/set aside \(It used numbers not in the facts: 300\.\)/);
  });
});
