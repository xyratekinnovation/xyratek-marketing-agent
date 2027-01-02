// The strategist: reads a draft campaign and its planned brands and suggests a sequence, a one-line angle for
// the top brands, and warnings. Uses the "bulk" model (free Gemini) on public data only; without AI it falls
// back to the default sequence and each brand's top fit reason. It never changes the sequence a person set:
// the suggestion waits on the campaign page until someone chooses to use it.
import { ModelCallRefused, type ModelGateway } from "@xyratek/ai";
import { DEFAULT_STEPS, recordAudit, schema, withWorkspace, type Database } from "@xyratek/db";
import { and, arrayContains, asc, desc, eq, inArray } from "drizzle-orm";
import { bestOpener } from "../drafting/draft.js";
import type { JobTypes } from "../queues.js";
import { rulesInWords } from "../scoring/rules.js";
import { type BrandForPlan, buildPlanPrompt, checkPlan, rulesPlan } from "../strategist/plan.js";

export const PLAN_VERSION = "rules-v1";
/** Brands given to the AI per plan; the rest keep their top fit reason as the angle. */
const BRANDS_FOR_AI = 25;
/** Score reasons that say nothing about what to lead with. */
const GENERIC_REASON = /^(Breaks a rule|Fits the ideal customer rules|No ideal customer)/;

export async function planCampaign(
  db: Database,
  gateway: ModelGateway | null,
  { workspaceId, campaignId }: JobTypes["plan-campaign"]["data"],
  jobId?: string,
): Promise<JobTypes["plan-campaign"]["result"]> {
  const startedAt = new Date();
  const loaded = await withWorkspace(db, workspaceId, async (tx) => {
    const [campaign] = await tx.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
    if (!campaign) return null;
    const [service] = await tx
      .select()
      .from(schema.services)
      .where(and(eq(schema.services.offer, campaign.offer), eq(schema.services.active, true)))
      .limit(1);
    const [icp] = campaign.icpId
      ? await tx.select().from(schema.icps).where(eq(schema.icps.id, campaign.icpId))
      : [undefined];
    const planned = await tx
      .select({
        id: schema.campaignLeads.id,
        leadId: schema.campaignLeads.leadId,
        companyId: schema.campaignLeads.companyId,
        score: schema.campaignLeads.score,
        name: schema.companies.name,
        country: schema.companies.country,
        category: schema.companies.category,
        platform: schema.companies.platform,
        summary: schema.companies.researchSummary,
      })
      .from(schema.campaignLeads)
      .innerJoin(schema.companies, eq(schema.companies.id, schema.campaignLeads.companyId))
      .where(and(eq(schema.campaignLeads.campaignId, campaignId), eq(schema.campaignLeads.status, "planned")))
      .orderBy(asc(schema.campaignLeads.position));
    const reasons = planned.length
      ? await tx
          .selectDistinctOn([schema.leadScores.leadId], {
            leadId: schema.leadScores.leadId,
            reasons: schema.leadScores.reasons,
          })
          .from(schema.leadScores)
          .where(
            and(
              inArray(
                schema.leadScores.leadId,
                planned.map((p) => p.leadId),
              ),
              eq(schema.leadScores.offer, campaign.offer),
            ),
          )
          .orderBy(schema.leadScores.leadId, desc(schema.leadScores.createdAt))
      : [];
    // Findings that support the offer, for brands whose score has no usable reason.
    const findings = planned.length
      ? await tx
          .select({ companyId: schema.signals.companyId, label: schema.signals.label })
          .from(schema.signals)
          .where(
            and(
              inArray(
                schema.signals.companyId,
                planned.map((p) => p.companyId),
              ),
              arrayContains(schema.signals.supports, [campaign.offer]),
            ),
          )
          .orderBy(desc(schema.signals.seenAt))
      : [];
    const angle = new Map<string, string | null>();
    for (const p of planned) {
      const reason = reasons
        .find((r) => r.leadId === p.leadId)
        ?.reasons.map((x) => x.text)
        .find((t) => !GENERIC_REASON.test(t));
      // Never lead with a gap ("No 3D viewer") or a tool fact ("Runs on Shopify"): same rule as the email template.
      const finding = bestOpener(findings.filter((f) => f.companyId === p.companyId))?.label;
      angle.set(p.leadId, reason ?? (finding ? `Lead with: ${finding}` : null));
    }
    return { campaign, service, icp, planned, reasons: angle };
  });
  if (!loaded) return { skipped: true, reason: "Campaign not found" };
  const { campaign, service, icp, planned } = loaded;
  if (campaign.status !== "draft") return { skipped: true, reason: "Only draft campaigns are planned" };

  const count = (key: (p: (typeof planned)[number]) => string) =>
    planned.reduce<Record<string, number>>((m, p) => ((m[key(p)] = (m[key(p)] ?? 0) + 1), m), {});
  const tierOf = (s: number) => (s >= 75 ? "A" : s >= 55 ? "B" : "C");
  const input = {
    offer: campaign.offer,
    serviceName: service?.name ?? campaign.offer,
    pitch: service?.pitch ?? "",
    proofPoints: service?.proofPoints ?? [],
    icpInWords: icp ? rulesInWords(icp.rules) : null,
    steps: campaign.steps,
    dailyCap: campaign.dailyCap,
    audienceSize: planned.length,
    byCountry: count((p) => p.country),
    byTier: count((p) => tierOf(p.score)),
  };
  const fallback = rulesPlan(input, DEFAULT_STEPS[campaign.offer]);

  const brands: BrandForPlan[] = planned.slice(0, BRANDS_FOR_AI).map((p, i) => ({
    ref: `B${i + 1}`,
    name: p.name,
    country: p.country,
    category: p.category,
    platform: p.platform,
    score: p.score,
    reason: loaded.reasons.get(p.leadId) ?? null,
    summary: p.summary,
  }));

  let plan = fallback;
  let aiAngles = new Map<string, string>();
  let model: string | null = null;
  if (gateway && planned.length) {
    const { system, user } = buildPlanPrompt(input, brands);
    try {
      const answer = await gateway.complete({
        workspaceId,
        purpose: "campaign_plan",
        agent: "strategist",
        // The offer and brands' public facts only; never contacts (AGENTS.md rule 4).
        dataClass: "public",
        model: "bulk",
        system,
        messages: [{ role: "user", content: user }],
        maxTokens: 1800,
        jobId,
      });
      try {
        const checked = checkPlan(
          answer.text,
          brands.map((b) => b.ref),
          fallback,
        );
        plan = checked.plan;
        aiAngles = checked.angles;
        model = answer.model;
      } catch {
        // An unreadable answer: the rules plan stands.
      }
    } catch (err) {
      if (!(err instanceof ModelCallRefused)) throw err; // busy provider: retry later
    }
  }

  await withWorkspace(db, workspaceId, async (tx) => {
    for (const [i, p] of planned.entries()) {
      const angle = aiAngles.get(`B${i + 1}`) ?? loaded.reasons.get(p.leadId) ?? null;
      await tx
        .update(schema.campaignLeads)
        .set({ angle, updatedAt: new Date() })
        .where(eq(schema.campaignLeads.id, p.id));
    }
    await tx
      .update(schema.campaigns)
      .set({
        plan,
        planStatus: model ? "ok" : "rules",
        planModel: model ? `${PLAN_VERSION}+${model}` : PLAN_VERSION,
        // The start time, not now: if someone asks again while this runs, the next sweep plans again.
        plannedAt: startedAt,
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, campaignId));
    await recordAudit(tx, {
      workspaceId,
      actorType: "agent",
      actorId: "strategist",
      action: "campaign.planned",
      entityType: "campaign",
      entityId: campaignId,
      data: { brands: planned.length, angles: aiAngles.size, model: model ?? "rules", version: PLAN_VERSION },
    });
  });
  return { skipped: false, brands: planned.length, ai: model != null };
}
