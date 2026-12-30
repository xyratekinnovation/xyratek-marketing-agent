// The strategist's prompt and the check on its answer. Public data only: the offer, the ideal customer
// rules and brands' public facts. Brands are referred to as B1, B2… so the answer cannot name people.
import { z } from "@xyratek/config/env";
import { type CampaignPlan, type CampaignStep, checkSteps } from "@xyratek/db";

export interface BrandForPlan {
  ref: string;
  name: string;
  country: string;
  category: string | null;
  platform: string;
  score: number;
  reason: string | null;
  summary: string | null;
}

export interface CampaignForPlan {
  offer: string;
  serviceName: string;
  pitch: string;
  proofPoints: string[];
  icpInWords: string | null;
  steps: CampaignStep[];
  dailyCap: number;
  audienceSize: number;
  byCountry: Record<string, number>;
  byTier: Record<string, number>;
}

export function buildPlanPrompt(c: CampaignForPlan, brands: BrandForPlan[]) {
  const system = [
    "You are the campaign strategist for Xyratek, which sells to direct-to-consumer brands. Answer with JSON only:",
    '{"summary": string, "steps": [{"day": number, "channel": "email" | "linkedin_task", "goal": string}],',
    ' "angles": [{"brand": "B1", "angle": string}], "warnings": [string]}',
    "",
    "Rules:",
    "- summary: 2 or 3 plain sentences: who this audience is and what to lead with.",
    "- steps: 2 to 5 steps. The first is an email on day 0. At least 2 days between steps; all within 30 days.",
    "  A linkedin_task is sent by a person, so use at most one. goal: one short sentence, no greetings.",
    "- angles: for each brand listed, one sentence on what to lead with, based only on its facts. No claims about results.",
    "- warnings: anything that could make this campaign go wrong (audience too small, mixed categories). Empty if none.",
    "- Never mention or invent people, emails or phone numbers.",
  ].join("\n");
  const user = [
    `Offer: ${c.serviceName} (${c.offer}). ${c.pitch}`,
    c.proofPoints.length ? `Proof points: ${c.proofPoints.join("; ")}.` : "",
    c.icpInWords ? `Ideal customer: ${c.icpInWords}.` : "",
    `Audience: ${c.audienceSize} brands. By country: ${words(c.byCountry)}. By tier: ${words(c.byTier)}.`,
    `Daily limit: ${c.dailyCap} first emails.`,
    `Current sequence: ${c.steps.map((s) => `day ${s.day} ${s.channel}: ${s.goal}`).join(" | ")}.`,
    "",
    "Brands (highest fit first):",
    ...brands.map(
      (b) =>
        `${b.ref}: ${b.name}, ${b.country}, ${b.category ?? "category unknown"}, ${b.platform}, fit ${b.score}.` +
        (b.reason ? ` Why: ${b.reason}` : "") +
        (b.summary ? ` Research: ${b.summary.slice(0, 400)}` : ""),
    ),
  ]
    .filter(Boolean)
    .join("\n");
  return { system, user };
}

const words = (m: Record<string, number>) =>
  Object.entries(m)
    .map(([k, v]) => `${k} ${v}`)
    .join(", ") || "none";

const PERSONAL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\+?\d[\d\s().-]{7,}\d/gi;
const clean = (t: string, max: number) => t.replace(PERSONAL, "").replace(/\s+/g, " ").trim().slice(0, max);

const answerSchema = z.object({
  summary: z.string().default(""),
  steps: z
    .array(
      z.object({
        day: z.coerce.number().int(),
        channel: z.enum(["email", "linkedin_task"]),
        goal: z.string(),
      }),
    )
    .default([]),
  angles: z.array(z.object({ brand: z.string(), angle: z.string() })).default([]),
  warnings: z.array(z.string()).default([]),
});

/**
 * Parses the answer. Suggested steps that break the sequence rules are replaced by the fallback; angles
 * for brands not listed are dropped. Throws when the answer is not JSON at all.
 */
export function checkPlan(
  text: string,
  refs: string[],
  fallback: CampaignPlan,
): { plan: CampaignPlan; angles: Map<string, string> } {
  const json = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const a = answerSchema.parse(JSON.parse(json.slice(json.indexOf("{"), json.lastIndexOf("}") + 1)));
  const steps = a.steps
    .map((s) => ({ ...s, goal: clean(s.goal, 140) }))
    .sort((x, y) => x.day - y.day)
    .slice(0, 5);
  const stepsOk =
    steps.length >= 2 &&
    !checkSteps(steps).length &&
    steps.every((s) => s.day <= 30) &&
    steps.filter((s) => s.channel === "linkedin_task").length <= 1;
  const known = new Set(refs);
  const angles = new Map<string, string>();
  for (const x of a.angles) {
    const angle = clean(x.angle, 200);
    if (known.has(x.brand.trim()) && angle.length >= 8) angles.set(x.brand.trim(), angle);
  }
  return {
    plan: {
      summary: clean(a.summary, 600) || fallback.summary,
      suggestedSteps: stepsOk ? steps : fallback.suggestedSteps,
      warnings: [...fallback.warnings, ...a.warnings.map((w) => clean(w, 200)).filter(Boolean)].slice(0, 5),
    },
    angles,
  };
}

/** The plan without AI: the audience in numbers, the default steps, and the fixed warnings. */
const COUNTRY_NAMES: Record<string, string> = { IN: "India", AE: "the UAE", GB: "the UK" };
const inWords = (m: Record<string, number>, name: (k: string) => string) =>
  Object.entries(m)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${v} ${name(k)}`)
    .join(", ");

export function rulesPlan(c: CampaignForPlan, defaultSteps: CampaignStep[]): CampaignPlan {
  const warnings: string[] = [];
  if (c.audienceSize === 0) warnings.push("No brands are planned. Widen the countries, tiers or categories.");
  else if (c.audienceSize < 20) warnings.push("Fewer than 20 brands: too few to learn what works.");
  const days = c.audienceSize ? Math.ceil(c.audienceSize / c.dailyCap) : 0;
  const summary = c.audienceSize
    ? `${c.audienceSize} brands: ${inWords(c.byCountry, (k) => `in ${COUNTRY_NAMES[k] ?? k}`)}; ` +
      `${inWords(c.byTier, (k) => `tier ${k}`)}. At ${c.dailyCap} first emails a day, reaching all of them takes ` +
      `about ${days} sending ${days === 1 ? "day" : "days"}. Lead with each brand's strongest fit reason, shown beside it.`
    : "No brands to plan yet.";
  return { summary, suggestedSteps: defaultSteps, warnings };
}
