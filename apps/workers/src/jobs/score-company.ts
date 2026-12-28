// Scores a brand for each lead offer, 0 to 100 with reasons. The ideal customer rules set a ceiling; the
// "bulk" model (free Gemini) judges fit within it from public data. With no AI, the rules-only score is
// used. Leads get the scores, a tier and a recommended offer; A and B become Qualified.
import { ModelCallRefused, type ModelGateway } from "@xyratek/ai";
import { loadTargeting, recordAudit, schema, withWorkspace, type Database } from "@xyratek/db";
import { and, eq, ne } from "drizzle-orm";
import type { JobTypes } from "../queues.js";
import { buildScoringPrompt, checkScores } from "../scoring/prompt.js";
import { checkOffer, type Offer, type OfferTarget, ruleScore, type Score, tierFor } from "../scoring/rules.js";

export const RULES_VERSION = "rules-v1";

export async function scoreCompany(
  db: Database,
  gateway: ModelGateway | null,
  { workspaceId, companyId }: JobTypes["score-company"]["data"],
  jobId?: string,
): Promise<JobTypes["score-company"]["result"]> {
  const targets: OfferTarget[] = (await loadTargeting(db, workspaceId)).map((t) => ({
    offer: t.service.offer,
    name: t.service.name,
    pitch: t.service.pitch,
    icps: t.icps,
  }));
  if (!targets.length) return { skipped: true, reason: "No active lead offers to score against" };

  const loaded = await withWorkspace(db, workspaceId, async (tx) => {
    const [company] = await tx.select().from(schema.companies).where(eq(schema.companies.id, companyId));
    const leads = await tx.select().from(schema.leads).where(eq(schema.leads.companyId, companyId));
    const signals = await tx
      .select({
        id: schema.signals.id,
        label: schema.signals.label,
        detail: schema.signals.detail,
        supports: schema.signals.supports,
        origin: schema.signals.origin,
      })
      .from(schema.signals)
      .where(and(eq(schema.signals.companyId, companyId), ne(schema.signals.origin, "sample")));
    return { company, leads, signals };
  });
  const c = loaded.company;
  if (!c || !loaded.leads.length) return { skipped: true, reason: "No lead for this brand" };

  const facts = {
    domain: c.domain,
    country: c.country,
    category: c.category,
    platform: c.platform,
    variantsPerProduct: c.variantsPerProduct,
    typicalOrderValue: c.typicalOrderValue,
    monthlyOrdersEstimate: c.monthlyOrdersEstimate,
    marketplaces: c.marketplaces,
  };
  const checks = targets.map((t) => checkOffer(t, facts));
  const supporting = (offer: Offer) => loaded.signals.filter((s) => (s.supports as string[]).includes(offer));
  const rules = new Map<Offer, Score>(checks.map((ch) => [ch.offer, ruleScore(ch, supporting(ch.offer))]));

  let scores: Score[] = [...rules.values()];
  let version = RULES_VERSION;
  if (gateway) {
    const { system, user } = buildScoringPrompt(
      {
        name: c.name,
        domain: c.domain,
        country: c.country,
        summary: c.researchSummary,
        facts: loaded.signals.filter((s) => s.origin === "crawler").map((s) => s.label),
        signals: loaded.signals
          .filter((s) => s.origin !== "crawler")
          .map((s) => ({ ...s, supports: s.supports as string[] })),
      },
      targets,
      checks,
    );
    try {
      const answer = await gateway.complete({
        workspaceId,
        purpose: "lead_scoring",
        agent: "scoring",
        // Brand facts, research and rules only; never contacts (AGENTS.md rule 4).
        dataClass: "public",
        model: "bulk",
        system,
        messages: [{ role: "user", content: user }],
        maxTokens: 700,
        jobId,
      });
      try {
        scores = checkScores(answer.text, checks, rules);
        version = `${RULES_VERSION}+${answer.model}`;
      } catch {
        // An unreadable answer: the rules-only score stands.
      }
    } catch (err) {
      if (!(err instanceof ModelCallRefused)) throw err; // busy provider: retry later
      // No AI configured or budget spent: the rules-only score stands.
    }
  }

  const best = scores.reduce((a, b) => (b.score > a.score ? b : a));
  const tier = tierFor(best.score);
  const icpId = checks.find((ch) => ch.offer === best.offer)?.icpId ?? null;

  await withWorkspace(db, workspaceId, async (tx) => {
    for (const lead of loaded.leads) {
      await tx.insert(schema.leadScores).values(
        scores.map((s) => ({
          workspaceId,
          leadId: lead.id,
          offer: s.offer,
          score: s.score,
          reasons: s.reasons,
          modelVersion: version,
        })),
      );
      // Scoring only moves leads that have not reached a person yet.
      const early = ["discovered", "researched", "qualified"].includes(lead.status);
      const takenIcp =
        icpId && !lead.icpId ? loaded.leads.some((other) => other.id !== lead.id && other.icpId === icpId) : true;
      await tx
        .update(schema.leads)
        .set({
          tier,
          recommendedOffer: best.offer,
          updatedAt: new Date(),
          ...(early
            ? { status: tier === "C" ? (lead.status === "qualified" ? "researched" : lead.status) : "qualified" }
            : {}),
          ...(!takenIcp ? { icpId } : {}),
        })
        .where(eq(schema.leads.id, lead.id));
      await recordAudit(tx, {
        workspaceId,
        actorType: "agent",
        actorId: "scoring",
        action: "lead.scored",
        entityType: "lead",
        entityId: lead.id,
        data: { offer: best.offer, score: best.score, tier, version },
      });
    }
  });
  return { skipped: false, tier, best: best.offer, score: best.score, version };
}
