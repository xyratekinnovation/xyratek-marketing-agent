// Campaign audiences and the strategist: who is chosen and why others are left out, the check on the AI's
// answer, and full plan runs against the database with and without a (fake) AI.
import { randomBytes } from "node:crypto";
import { type CallRecord, ModelGateway, type Provider } from "@xyratek/ai";
import { createDb, DEFAULT_STEPS, schema, selectAudience, withWorkspace } from "@xyratek/db";
import { Queue } from "bullmq";
import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { redis } from "../src/connections.js";
import { env } from "../src/env.js";
import { planCampaign } from "../src/jobs/plan-campaign.js";
import { planSweep } from "../src/jobs/plan-sweep.js";
import { checkPlan, rulesPlan } from "../src/strategist/plan.js";

const input = {
  offer: "configurator",
  serviceName: "3D product configurator",
  pitch: "See it in 3D.",
  proofPoints: [],
  icpInWords: null,
  steps: DEFAULT_STEPS.configurator,
  dailyCap: 15,
  audienceSize: 12,
  byCountry: { IN: 12 },
  byTier: { A: 4, B: 8 },
};

describe("the strategist's answer", () => {
  const fallback = rulesPlan(input, DEFAULT_STEPS.configurator);

  it("warns when the audience is small and estimates sending days", () => {
    expect(fallback.warnings[0]).toMatch(/Fewer than 20/);
    expect(fallback.summary).toMatch(/about 1 sending day\b/);
  });

  it("keeps good steps and angles for listed brands only, without emails or phone numbers", () => {
    const { plan, angles } = checkPlan(
      JSON.stringify({
        summary: "Furniture brands in India. Write to ravi@oak.example or +91 98765 43210.",
        steps: [
          { day: 5, channel: "email", goal: "Follow-up on returns" },
          { day: 0, channel: "email", goal: "Intro with a 3D view" },
        ],
        angles: [
          { brand: "B1", angle: "Lead with its 14 sofa fabrics." },
          { brand: "B9", angle: "Not a brand we listed." },
        ],
        warnings: ["Mixed categories"],
      }),
      ["B1", "B2"],
      fallback,
    );
    expect(plan.suggestedSteps.map((s) => s.day)).toEqual([0, 5]);
    expect(plan.summary).not.toMatch(/@|98765/);
    expect([...angles.keys()]).toEqual(["B1"]);
    expect(plan.warnings).toEqual([...fallback.warnings, "Mixed categories"]);
  });

  it("falls back to the default steps when the suggestion breaks the rules", () => {
    const { plan } = checkPlan(
      JSON.stringify({
        steps: [
          { day: 0, channel: "linkedin_task", goal: "Connect" },
          { day: 1, channel: "email", goal: "Intro" },
        ],
      }),
      [],
      fallback,
    );
    expect(plan.suggestedSteps).toEqual(DEFAULT_STEPS.configurator);
    expect(() => checkPlan("not json", [], fallback)).toThrow();
  });
});

const { db, close } = createDb(env.DATABASE_URL, { max: 2 });
const connection = redis();
const tag = randomBytes(4).toString("hex");
const queue = new Queue(`plan-test-${tag}`, { connection, prefix: "xyratek-test" });
let workspaceId = "";
let campaignId = "";
const companies: Record<string, string> = {};

/** A brand with a lead scored for the configurator, and optionally a contact. */
async function brand(
  name: string,
  score: number,
  opts: { country?: "IN" | "GB"; category?: string; contact?: "ok" | "blocked" | "none" } = {},
) {
  const [c] = await db
    .insert(schema.companies)
    .values({
      workspaceId,
      name,
      domain: `${name.toLowerCase()}-${tag}.example`,
      country: opts.country ?? "IN",
      category: opts.category ?? "Furniture",
      platform: "shopify",
      researchSummary: `${name} sells furniture online.`,
    })
    .returning();
  const [l] = await db.insert(schema.leads).values({ workspaceId, companyId: c!.id, status: "qualified" }).returning();
  await db.insert(schema.leadScores).values({
    workspaceId,
    leadId: l!.id,
    offer: "configurator",
    score,
    reasons: [{ text: `${name} has many variants` }],
    modelVersion: "rules-v1",
  });
  if ((opts.contact ?? "ok") !== "none") {
    await db.insert(schema.contacts).values({
      workspaceId,
      companyId: c!.id,
      name: `Owner of ${name}`,
      email: `owner@${c!.domain}`,
      lawfulBasis: opts.contact === "blocked" ? "blocked_consent_required" : "legitimate_interest",
    });
  }
  companies[name] = c!.id;
  return { companyId: c!.id, leadId: l!.id };
}

beforeAll(async () => {
  const [w] = await db
    .insert(schema.workspaces)
    .values({ name: "Plan test", slug: `plan-test-${tag}` })
    .returning();
  workspaceId = w!.id;
  await db.insert(schema.services).values({
    workspaceId,
    name: "3D product configurator",
    offer: "configurator",
    pitch: "See it in 3D.",
    isLeadOffer: true,
  });
  await brand("Oak", 90);
  const teak = await brand("Teak", 70);
  // Teak's score gives only a generic reason, so its angle comes from its finding.
  await db
    .update(schema.leadScores)
    .set({ reasons: [{ text: "Fits the ideal customer rules" }] })
    .where(eq(schema.leadScores.leadId, teak.leadId));
  await db.insert(schema.signals).values({
    workspaceId,
    companyId: teak.companyId,
    label: "No 3D or AR viewer",
    sourceUrl: "https://teak.example",
    seenAt: new Date(),
    supports: ["configurator"],
  });
  await db.insert(schema.signals).values({
    workspaceId,
    companyId: teak.companyId,
    label: "Teak tables in 9 finishes",
    sourceUrl: "https://teak.example/p",
    seenAt: new Date(),
    supports: ["configurator"],
    origin: "research",
  });
  await brand("Pine", 40); // tier C
  await brand("Ash", 80, { contact: "none" });
  await brand("Elm", 80, { country: "GB", contact: "blocked" });
  await brand("Ring", 85, { category: "Jewellery" });
  await brand("Birch", 78);
  await db.insert(schema.suppressions).values({
    workspaceId,
    kind: "domain",
    value: `birch-${tag}.example`,
    reason: "test",
  });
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

const filters = {
  offer: "configurator" as const,
  countries: ["IN" as const, "GB" as const],
  tiers: ["A" as const, "B" as const],
  categories: ["Furniture"],
};

describe("choosing a campaign's audience", () => {
  it("takes contactable brands in the tiers and categories, best first, and says why others were left out", async () => {
    const audience = await withWorkspace(db, workspaceId, (tx) => selectAudience(tx, filters));
    expect(audience.brands.map((b) => b.name)).toEqual(["Oak", "Teak"]);
    expect(audience.brands[0]).toMatchObject({ tier: "A", score: 90, topReason: "Oak has many variants" });
    expect(audience.skipped).toMatchObject({ doNotContact: 1, noContact: 2, inOtherCampaign: 0 });
  });

  it("leaves out brands already planned in another open campaign", async () => {
    const [k] = await db
      .insert(schema.campaigns)
      .values({
        workspaceId,
        name: "Furniture India",
        offer: "configurator",
        countries: ["IN"],
        tiers: ["A", "B"],
        categories: ["Furniture"],
        steps: DEFAULT_STEPS.configurator,
        planRequestedAt: new Date(),
      })
      .returning();
    campaignId = k!.id;
    const audience = await withWorkspace(db, workspaceId, (tx) => selectAudience(tx, filters));
    await db.insert(schema.campaignLeads).values(
      audience.brands.map((b, i) => ({
        workspaceId,
        campaignId,
        companyId: b.companyId,
        leadId: b.leadId,
        position: i + 1,
        score: b.score,
      })),
    );
    const other = await withWorkspace(db, workspaceId, (tx) => selectAudience(tx, filters));
    expect(other.brands).toEqual([]);
    expect(other.skipped.inOtherCampaign).toBe(2);
    const same = await withWorkspace(db, workspaceId, (tx) => selectAudience(tx, { ...filters, campaignId }));
    expect(same.brands).toHaveLength(2);
  });
});

describe("planning a campaign", () => {
  it("is due once asked for", async () => {
    await planSweep(db, queue);
    const jobs = (await queue.getJobs(["waiting"])).filter((j) => j.data.workspaceId === workspaceId);
    expect(jobs.map((j) => j.data.campaignId)).toEqual([campaignId]);
  });

  it("plans from the rules alone without AI, and is not due again", async () => {
    expect(await planCampaign(db, null, { workspaceId, campaignId })).toEqual({ skipped: false, brands: 2, ai: false });
    const [k] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
    expect(k).toMatchObject({ planStatus: "rules", planModel: "rules-v1" });
    expect(k!.plan!.suggestedSteps).toEqual(DEFAULT_STEPS.configurator);
    const planned = await db
      .select({ angle: schema.campaignLeads.angle })
      .from(schema.campaignLeads)
      .where(eq(schema.campaignLeads.campaignId, campaignId))
      .orderBy(asc(schema.campaignLeads.position));
    expect(planned.map((p) => p.angle)).toEqual(["Oak has many variants", "Lead with: Teak tables in 9 finishes"]);
    await queue.obliterate({ force: true });
    await planSweep(db, queue);
    expect(await queue.getJobs(["waiting"])).toEqual([]);
  });

  it("uses the AI's angles and steps, sending only public data", async () => {
    const records: CallRecord[] = [];
    const prompts: string[] = [];
    const provider: Provider = {
      name: "gemini",
      trainsOnInputs: true,
      free: true,
      complete: async (req) => {
        prompts.push(req.system + JSON.stringify(req.messages));
        return {
          text: JSON.stringify({
            summary: "Two furniture brands with many variants.",
            steps: [
              { day: 0, channel: "email", goal: "Intro with a 3D view of a sofa" },
              { day: 3, channel: "linkedin_task", goal: "Connection note" },
              { day: 7, channel: "email", goal: "Returns angle" },
            ],
            angles: [{ brand: "B2", angle: "Lead with its teak finishes." }],
            warnings: [],
          }),
          stopReason: "stop",
          usage: { inputTokens: 900, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 },
        };
      },
    };
    const gateway = new ModelGateway({
      providers: { gemini: provider },
      store: { record: async (r) => void records.push(r), monthToDateMicroUsd: async () => 0 },
      monthlyBudgetUsd: 5,
    });
    expect(await planCampaign(db, gateway, { workspaceId, campaignId })).toMatchObject({ ai: true });
    expect(records[0]).toMatchObject({ dataClass: "public", agent: "strategist" });
    expect(prompts[0]).toContain("Oak");
    expect(prompts[0]).not.toMatch(/owner@|Owner of/);

    const [k] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
    expect(k!.planStatus).toBe("ok");
    expect(k!.plan!.suggestedSteps.map((s) => s.day)).toEqual([0, 3, 7]);
    // The sequence a person set is not changed.
    expect(k!.steps).toEqual(DEFAULT_STEPS.configurator);
    const angles = await db
      .select({ angle: schema.campaignLeads.angle })
      .from(schema.campaignLeads)
      .where(eq(schema.campaignLeads.campaignId, campaignId))
      .orderBy(asc(schema.campaignLeads.position));
    expect(angles.map((a) => a.angle)).toEqual(["Oak has many variants", "Lead with its teak finishes."]);
  });
});
