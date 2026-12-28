// The scoring prompt and the check on its answer. Public data only: the research summary, website facts
// and signals; never contacts.
import { z } from "@xyratek/config/env";
import { ceiling, clamp, type Offer, type OfferTarget, type RuleCheck, rulesInWords, type Score } from "./rules.js";

export interface BrandForScoring {
  name: string;
  domain: string;
  country: string;
  summary: string | null;
  facts: string[];
  signals: { id: string; label: string; detail: string; supports: string[] }[];
}

export function buildScoringPrompt(brand: BrandForScoring, targets: OfferTarget[], checks: RuleCheck[]) {
  const system = [
    "You judge how well a direct-to-consumer brand fits each service Xyratek sells. Answer with JSON only:",
    '{"scores": [{"offer": string, "score": number, "reasons": [string]}]}',
    "",
    "Rules:",
    "- One entry per service listed, score 0 to 100: 80+ strong fit and a clear reason to act now; 55-79 good fit; under 55 weak.",
    "- 2 or 3 reasons each, one short sentence, based only on the facts given. Say what is missing if it matters.",
    "- A brand that breaks the ideal customer rules should score low.",
    "- Never mention people.",
  ].join("\n");
  const user = [
    `Brand: ${brand.name} (${brand.domain}), ${brand.country}.`,
    brand.summary ? `Research summary: ${brand.summary}` : "No research summary yet.",
    brand.facts.length ? `Facts from the website: ${brand.facts.join("; ")}.` : "",
    brand.signals.length ? `Findings:\n${brand.signals.map((s) => `- ${s.label}: ${s.detail}`).join("\n")}` : "",
    "",
    "Services:",
    ...targets.map((t) => {
      const c = checks.find((x) => x.offer === t.offer)!;
      const icp = t.icps.find((i) => i.id === c.icpId);
      const check = !c.match
        ? "no ideal customer defined"
        : c.match.failed.length
          ? `breaks: ${c.match.failed.join("; ")}`
          : `fits the rules${c.match.unknown.length ? ` (not known: ${c.match.unknown.join(", ")})` : ""}`;
      return `- ${t.offer}: ${t.name}. ${t.pitch}\n  Ideal customer: ${icp ? rulesInWords(icp.rules) : "none"}.\n  Rule check: ${check}.`;
    }),
  ].join("\n");
  return { system, user };
}

const answerSchema = z.object({
  scores: z.array(
    z.object({
      offer: z.string(),
      score: z.coerce.number(),
      reasons: z.array(z.string().trim().min(3).max(300)).default([]),
    }),
  ),
});

/** Parses the answer; applies the rules' ceiling; any offer the AI left out falls back to the rule score. */
export function checkScores(text: string, checks: RuleCheck[], fallback: Map<Offer, Score>): Score[] {
  const json = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const parsed = answerSchema.parse(JSON.parse(json.slice(json.indexOf("{"), json.lastIndexOf("}") + 1)));
  return checks.map((check) => {
    const ai = parsed.scores.find((s) => s.offer === check.offer);
    if (!ai || !Number.isFinite(ai.score)) return fallback.get(check.offer)!;
    const cap = ceiling(check);
    const reasons = ai.reasons
      .slice(0, 3)
      .map((text) => ({ text: text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "") }));
    if (check.match?.failed.length)
      reasons.unshift(...check.match.failed.map((f) => ({ text: `Breaks a rule: ${f}` })));
    return { offer: check.offer, score: clamp(Math.min(ai.score, cap)), reasons: reasons.slice(0, 4) };
  });
}
