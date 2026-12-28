// Lead scoring: rule scores, the rules' ceiling on AI scores, tiers, and a full run against the database
// with and without a (fake) AI.
import { randomBytes } from "node:crypto";
import { type CallRecord, ModelGateway, type Provider } from "@xyratek/ai";
import { createDb, schema } from "@xyratek/db";
import { Queue } from "bullmq";
import { and, desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { redis } from "../src/connections.js";
import { env } from "../src/env.js";
import { scoreCompany } from "../src/jobs/score-company.js";
import { scoreSweep } from "../src/jobs/score-sweep.js";
import { checkScores } from "../src/scoring/prompt.js";
import { checkOffer, type OfferTarget, ruleScore, tierFor } from "../src/scoring/rules.js";

const facts = {
  domain: "oak.example",
  country: "IN" as const,
  category: "Furniture",
  platform: "shopify" as const,
  variantsPerProduct: 6,
  typicalOrderValue: 40000,
  monthlyOrdersEstimate: null,
  marketplaces: [],
};
const configurator: OfferTarget = {
  offer: "configurator",
  name: "3D product configurator",
  pitch: "See it in 3D.",
  icps: [
    { id: "icp-strict", name: "Strict", rules: { countries: ["GB"], categories: ["Jewellery"] } },
    {
      id: "icp-fit",
      name: "Furniture India",
      rules: { countries: ["IN"], categories: ["Furniture"], minVariantsPerProduct: 4 },
    },
  ],
};

describe("rule scoring", () => {
  it("picks the ICP the brand fits best", () => {
    expect(checkOffer(configurator, facts)).toMatchObject({ icpId: "icp-fit", match: { matches: true } });
  });

  it("scores a fit higher with supporting signals, and caps broken rules", () => {
    const fit = ruleScore(checkOffer(configurator, facts), [
      { id: "s1", label: "Sofas in 14 fabrics" },
      { id: "s2", label: "No 3D viewer" },
    ]);
    expect(fit.score).toBe(76);
    expect(fit.reasons).toEqual([
      { text: "Fits the ideal customer rules" },
      { text: "Sofas in 14 fabrics", signalId: "s1" },
      { text: "No 3D viewer", signalId: "s2" },
    ]);
    const broken = ruleScore(checkOffer({ ...configurator, icps: [configurator.icps[0]!] }, facts), []);
    expect(broken.score).toBe(10);
    expect(broken.reasons[0]!.text).toMatch(/^Breaks a rule: Country India is not targeted/);
  });

  it("gives tiers at 75 and 55", () => {
    expect([tierFor(75), tierFor(74), tierFor(55), tierFor(54)]).toEqual(["A", "B", "B", "C"]);
  });

  it("caps the AI's score when a rule is broken, and falls back for offers it skipped", () => {
    const broken = checkOffer({ ...configurator, icps: [configurator.icps[0]!] }, facts);
    const fallback = new Map([["configurator" as const, ruleScore(broken, [])]]);
    const scores = checkScores(
      JSON.stringify({ scores: [{ offer: "configurator", score: 95, reasons: ["Great fit"] }] }),
      [broken],
      fallback,
    );
    expect(scores[0]!.score).toBe(15);
    expect(scores[0]!.reasons[0]!.text).toMatch(/^Breaks a rule/);
    expect(checkScores(JSON.stringify({ scores: [] }), [broken], fallback)[0]).toEqual(fallback.get("configurator"));
  });
});

const { db, close } = createDb(env.DATABASE_URL, { max: 2 });
const connection = redis();
const tag = randomBytes(4).toString("hex");
const queue = new Queue(`score-test-${tag}`, { connection, prefix: "xyratek-test" });
let workspaceId = "";
let companyId = "";
let leadId = "";
let icpId = "";

function aiGateway(score: number) {
  const records: CallRecord[] = [];
  const provider: Provider = {
    name: "gemini",
    trainsOnInputs: true,
    free: true,
    complete: async () => ({
      text: JSON.stringify({
        scores: [{ offer: "configurator", score, reasons: ["Variant-heavy furniture with no 3D viewer"] }],
      }),
      stopReason: "stop",
      usage: { inputTokens: 800, outputTokens: 80, cacheReadTokens: 0, cacheWriteTokens: 0 },
    }),
  };
  return {
    records,
    gateway: new ModelGateway({
      providers: { gemini: provider },
      store: { record: async (r) => void records.push(r), monthToDateMicroUsd: async () => 0 },
      monthlyBudgetUsd: 5,
    }),
  };
}

beforeAll(async () => {
  const [w] = await db
    .insert(schema.workspaces)
    .values({ name: "Score test", slug: `score-test-${tag}` })
    .returning();
  workspaceId = w!.id;
  const [svc] = await db
    .insert(schema.services)
    .values({
      workspaceId,
      name: "3D product configurator",
      offer: "configurator",
      pitch: "See it in 3D.",
      isLeadOffer: true,
    })
    .returning();
  const [icp] = await db
    .insert(schema.icps)
    .values({
      workspaceId,
      serviceId: svc!.id,
      name: "Furniture India",
      rules: { countries: ["IN"], categories: ["Furniture"] },
    })
    .returning();
  icpId = icp!.id;
  const [c] = await db
    .insert(schema.companies)
    .values({
      workspaceId,
      name: "Oak",
      domain: "oak.example",
      country: "IN",
      category: "Furniture",
      platform: "shopify",
      crawlStatus: "ok",
      crawledAt: new Date(Date.now() - 60_000),
    })
    .returning();
  companyId = c!.id;
  const [l] = await db.insert(schema.leads).values({ workspaceId, companyId, status: "researched" }).returning();
  leadId = l!.id;
  await db.insert(schema.signals).values({
    workspaceId,
    companyId,
    label: "Sofas in 14 fabrics",
    sourceUrl: "https://oak.example/p",
    seenAt: new Date(),
    supports: ["configurator"],
    origin: "research",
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

const queuedIds = async () =>
  (await queue.getJobs(["waiting"])).filter((j) => j.data.workspaceId === workspaceId).map((j) => j.data.companyId);

describe("scoring a brand", () => {
  it("is due once read, and waits for research when AI is on", async () => {
    await scoreSweep(db, queue, { perSweep: 50, aiConfigured: true });
    expect(await queuedIds()).toEqual([]);
    await scoreSweep(db, queue, { perSweep: 50, aiConfigured: false });
    expect(await queuedIds()).toEqual([companyId]);
    await queue.drain();
  });

  it("scores from the rules alone without AI, qualifying the lead", async () => {
    const r = await scoreCompany(db, null, { workspaceId, companyId });
    expect(r).toMatchObject({ skipped: false, best: "configurator", version: "rules-v1" });
    const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId));
    expect(lead).toMatchObject({ recommendedOffer: "configurator", icpId });
    expect(lead!.tier).toBe(r.skipped ? null : (r as { tier: string }).tier);
    expect(["qualified", "researched"]).toContain(lead!.status);
  });

  it("uses the AI's score within the rules, and records the call as public", async () => {
    const { gateway, records } = aiGateway(88);
    const r = await scoreCompany(db, gateway, { workspaceId, companyId }, "job-9");
    expect(r).toMatchObject({ score: 88, tier: "A", version: "rules-v1+gemini-3.1-flash-lite" });
    expect(records[0]).toMatchObject({
      dataClass: "public",
      purpose: "lead_scoring",
      agent: "scoring",
      jobId: "job-9",
    });
    const [latest] = await db
      .select()
      .from(schema.leadScores)
      .where(and(eq(schema.leadScores.leadId, leadId), eq(schema.leadScores.offer, "configurator")))
      .orderBy(desc(schema.leadScores.createdAt))
      .limit(1);
    expect(latest).toMatchObject({ score: 88, reasons: [{ text: "Variant-heavy furniture with no 3D viewer" }] });
    const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId));
    expect(lead).toMatchObject({ tier: "A", status: "qualified" });
  });

  it("is not due again until something changes; an ICP edit makes it due", async () => {
    await scoreSweep(db, queue, { perSweep: 50, aiConfigured: false });
    expect(await queuedIds()).toEqual([]);
    await db
      .update(schema.icps)
      .set({ rules: { countries: ["GB"] }, updatedAt: new Date() })
      .where(eq(schema.icps.id, icpId));
    await scoreSweep(db, queue, { perSweep: 50, aiConfigured: false });
    expect(await queuedIds()).toEqual([companyId]);
  });

  it("drops the score and tier when the brand now breaks the rules", async () => {
    const { gateway } = aiGateway(95);
    expect(await scoreCompany(db, gateway, { workspaceId, companyId })).toMatchObject({ score: 35, tier: "C" }); // one broken rule: at most 35
    const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId));
    expect(lead).toMatchObject({ tier: "C", status: "researched" });
  });
});
