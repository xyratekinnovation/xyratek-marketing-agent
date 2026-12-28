// Fit scores from the ideal customer rules alone. Used as the score when no AI is set up, and as a hard
// limit on the AI's score: a brand that breaks a rule cannot score high, whatever the AI thinks.
import type { CompanyFacts, IcpMatch, IcpRules } from "@xyratek/db";
import { matchIcp } from "@xyratek/db";

export type Offer = "configurator" | "site3d" | "automation";

export interface OfferTarget {
  offer: Offer;
  name: string;
  pitch: string;
  icps: { id: string; name: string; rules: IcpRules }[];
}

export interface RuleCheck {
  offer: Offer;
  /** The ICP the brand fits best (fewest broken rules, then fewest unknowns); null if the offer has none. */
  icpId: string | null;
  match: IcpMatch | null;
}

/** Checks a brand against every active ICP of an offer and keeps the best. */
export function checkOffer(target: OfferTarget, facts: CompanyFacts): RuleCheck {
  let best: RuleCheck = { offer: target.offer, icpId: null, match: null };
  for (const icp of target.icps) {
    const m = matchIcp(icp.rules, facts);
    const better =
      !best.match ||
      m.failed.length < best.match.failed.length ||
      (m.failed.length === best.match.failed.length && m.unknown.length < best.match.unknown.length);
    if (better) best = { offer: target.offer, icpId: icp.id, match: m };
  }
  return best;
}

/** The most a brand can score for an offer: rules decide the ceiling. */
export function ceiling(check: RuleCheck): number {
  if (!check.match) return 40; // no ideal customer defined for this offer yet
  if (check.match.failed.length >= 2) return 15;
  if (check.match.failed.length === 1) return 35;
  return 100;
}

export interface Score {
  offer: Offer;
  score: number;
  reasons: { text: string; signalId?: string }[];
}

/** A score from rules and the website's signals only: no AI, no cost. */
export function ruleScore(check: RuleCheck, supportingSignals: { id: string; label: string }[]): Score {
  const reasons: Score["reasons"] = [];
  let score: number;
  if (!check.match) {
    score = 20 + Math.min(20, supportingSignals.length * 5);
    reasons.push({ text: "No ideal customer is defined for this offer yet" });
  } else if (check.match.failed.length) {
    score = check.match.failed.length >= 2 ? 10 : 25;
    for (const f of check.match.failed) reasons.push({ text: `Breaks a rule: ${f}` });
  } else {
    score = 60 + Math.min(30, supportingSignals.length * 8) - Math.min(30, check.match.unknown.length * 6);
    reasons.push({ text: "Fits the ideal customer rules" });
    if (check.match.unknown.length) {
      reasons.push({ text: `Not known yet: ${check.match.unknown.join(", ").toLowerCase()}` });
    }
  }
  for (const s of supportingSignals.slice(0, 3)) reasons.push({ text: s.label, signalId: s.id });
  return { offer: check.offer, score: clamp(Math.min(score, ceiling(check))), reasons };
}

export const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** A, B or C from the best offer's score. A and B are worth contacting. */
export function tierFor(best: number): "A" | "B" | "C" {
  return best >= 75 ? "A" : best >= 55 ? "B" : "C";
}

/** The ICP rules in words, for the AI prompt. */
export function rulesInWords(rules: IcpRules): string {
  const parts: string[] = [];
  if (rules.countries?.length) parts.push(`countries ${rules.countries.join("/")}`);
  if (rules.categories?.length) parts.push(`categories ${rules.categories.join(", ")}`);
  if (rules.platforms?.length) parts.push(`store on ${rules.platforms.join("/")}`);
  if (rules.minVariantsPerProduct != null) parts.push(`at least ${rules.minVariantsPerProduct} variants per product`);
  const ov = Object.entries(rules.minOrderValue ?? {}).map(([c, v]) => `${c} ${v}`);
  if (ov.length) parts.push(`order value at least ${ov.join(", ")}`);
  if (rules.monthlyOrders)
    parts.push(`monthly orders ${rules.monthlyOrders.min ?? 0}–${rules.monthlyOrders.max ?? "any"}`);
  if (rules.needsMarketplace) parts.push("also sells on a marketplace");
  if (rules.requiredSignals?.length) parts.push(`look for: ${rules.requiredSignals.join(", ")}`);
  if (rules.exclude?.length) parts.push(`leave out: ${rules.exclude.join("; ")}`);
  return parts.join("; ") || "no rules";
}
