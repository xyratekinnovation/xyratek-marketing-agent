// The drafting agent's prompt, the checks on its answer, and the template used without AI. The AI sees the
// brand's public facts only and writes a template with {first_name}, {brand} and {sender_name}; it is never
// told who the email is for. Findings are referred to as F1, F2… so every claim can be traced to a page.
import { z } from "@xyratek/config/env";
import { unknownPlaceholders } from "@xyratek/db";

export interface Finding {
  ref: string;
  signalId: string;
  label: string;
  detail: string;
  sourceUrl: string;
}

export interface DraftInput {
  brand: string;
  country: string;
  category: string | null;
  platform: string;
  researchSummary: string | null;
  findings: Finding[];
  angle: string | null;
  offerName: string;
  pitch: string;
  proofPoints: string[];
  stepGoal: string;
  /** Set for a follow-up: it goes in the same thread as the first email. */
  followUp?: FollowUp;
}

export interface FollowUp {
  /** 1 for the first follow-up. */
  number: number;
  /** No email comes after this one. */
  last: boolean;
  /** "Re: " and the first email's subject template. */
  subject: string;
  /** Our earlier emails' templates ({first_name} etc. unfilled, footer removed), oldest first. */
  earlier: string[];
  /** Refs of findings the earlier emails already used, so this one can bring something new. */
  usedRefs: string[];
}

export interface Draft {
  subject: string;
  body: string;
  /** Refs of the findings it is based on. */
  cites: string[];
  warnings: string[];
}

const COUNTRY_NOTES: Record<string, string> = {
  IN: "India: friendly and direct; prices in rupees (₹).",
  AE: "UAE: polite and concise; prices in dirhams (AED).",
  GB: "UK: understated and brief; prices in pounds (£). No hype.",
};

export function buildDraftPrompt(d: DraftInput): { system: string; user: string } {
  if (d.followUp) return buildFollowUpPrompt(d, d.followUp);
  const system = [
    "You write the first cold email from Xyratek, a small studio in Coimbatore, India, to a direct-to-consumer brand.",
    'Answer with JSON only: {"subject": string, "body": string, "cites": ["F1"]}',
    "",
    "Rules:",
    "- Write a template. Use {first_name} for the reader's first name and {brand} for the brand's name.",
    "  No other placeholders. Do not sign off: the signature is added for you.",
    '- Start the body with "Hi {first_name},". 60 to 120 words. Plain text, short paragraphs, no bullet points.',
    "- Open with one specific, true observation about the brand from the findings, and cite it.",
    "- Then one or two sentences on how the offer helps a brand like this, then one low-effort question as the call to action.",
    "- Only state facts that are in the findings or the research summary. Any number you use must appear there or in the proof points.",
    "  cites: the findings you used (at least one).",
    "- Subject: under 60 characters, lower-key, no clickbait, no exclamation marks, no emoji.",
    '- No links, email addresses or phone numbers. No promises of results, no "guarantee", no urgency.',
    "- You do not know who the reader is. Never invent or mention a person.",
  ].join("\n");
  const user = [
    `Brand: {brand} (${d.brand}), ${d.category ?? "category unknown"}, sells on ${d.platform}. ${COUNTRY_NOTES[d.country] ?? ""}`,
    d.researchSummary ? `Research summary: ${d.researchSummary.slice(0, 600)}` : "",
    "Findings:",
    ...(d.findings.length
      ? d.findings.map((f) => `${f.ref}: ${f.label}${f.detail ? `. ${f.detail.slice(0, 200)}` : ""}`)
      : ["(none)"]),
    d.angle ? `Suggested angle: ${d.angle}` : "",
    `Offer: ${d.offerName}. ${d.pitch}`,
    d.proofPoints.length ? `Proof points: ${d.proofPoints.join("; ")}` : "",
    `Goal of this email: ${d.stepGoal}`,
  ]
    .filter(Boolean)
    .join("\n");
  return { system, user };
}

function buildFollowUpPrompt(d: DraftInput, f: FollowUp): { system: string; user: string } {
  const system = [
    `You write follow-up email number ${f.number} from Xyratek, a small studio in Coimbatore, India, to a direct-to-consumer brand that has not answered yet.`,
    "It is sent in the same thread, under the earlier emails, so do not repeat them.",
    'Answer with JSON only: {"body": string, "cites": ["F2"]}',
    "",
    "Rules:",
    "- Write a template. Use {first_name} for the reader's first name and {brand} for the brand's name.",
    "  No other placeholders. Do not sign off: the signature is added for you.",
    '- Start the body with "Hi {first_name},". 30 to 80 words. Plain text, short paragraphs, no bullet points.',
    f.last
      ? "- This is the last email: say politely that you will not write again, and that a reply is welcome any time."
      : "- Add one new, specific and true point from the findings (prefer one the earlier emails did not use), then one easy question.",
    '- If the goal mentions a link, a demo or a call, offer it in words ("I can send…"); never include a link.',
    "- Only state facts that are in the findings or the research summary. Any number you use must appear there or in the proof points.",
    "  cites: the findings you used (at least one).",
    '- Never guilt-trip ("did you see my email?", "just checking in"), no urgency, no "guarantee", no links, email addresses or phone numbers.',
    "- You do not know who the reader is. Never invent or mention a person.",
  ].join("\n");
  const { user } = buildDraftPrompt({ ...d, followUp: undefined });
  const earlier = f.earlier.map((e, i) => `Earlier email ${i + 1}:\n${e.slice(0, 1200)}`).join("\n\n");
  const used = f.usedRefs.length ? `Findings already used: ${f.usedRefs.join(", ")}` : "";
  return { system, user: [user, used, earlier].filter(Boolean).join("\n\n") };
}

const answerSchema = z.object({
  subject: z.string().default(""),
  body: z.string(),
  cites: z.array(z.string()).default([]),
});

const CONTACT_DETAILS = /https?:\/\/|www\.|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\+?\d[\d\s().-]{8,}\d/i;
const SPAMMY =
  /\b(guarantee[ds]?|risk[- ]free|act now|limited time|100% free|no obligation|click here|urgent)\b|!{2,}/i;
const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
/** Numbers as written: 455, 1,800, 4.5, 25%. */
const numbersIn = (t: string) =>
  [...t.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0].replace(/,/g, "")).filter((n) => n.length > 0);

export class DraftRejected extends Error {}

/**
 * Checks an AI answer and returns the draft, or throws DraftRejected with the reason in words. A draft is
 * rejected, not repaired, when it could mislead: an unknown placeholder, contact details, a number that is in
 * none of the facts it was given, or no citation. Smaller things become warnings for the reviewer.
 */
export function checkDraft(text: string, d: DraftInput): Draft {
  const json = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let a: z.infer<typeof answerSchema>;
  try {
    a = answerSchema.parse(JSON.parse(json.slice(json.indexOf("{"), json.lastIndexOf("}") + 1)));
  } catch {
    throw new DraftRejected("The answer was not readable.");
  }
  // A follow-up keeps the thread's subject; the AI does not choose it.
  const subject = (d.followUp?.subject ?? a.subject).replace(/\s+/g, " ").trim();
  const body = a.body
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!subject || !body) throw new DraftRejected("The subject or body was empty.");
  const unknown = unknownPlaceholders(`${subject}\n${body}`);
  if (unknown.length) throw new DraftRejected(`It used unknown placeholders: ${unknown.join(", ")}.`);
  if (CONTACT_DETAILS.test(`${subject}\n${body}`))
    throw new DraftRejected("It included a link, email or phone number.");

  const known = new Map(d.findings.map((f) => [f.ref, f]));
  const cites = [...new Set(a.cites.map((c) => c.trim()))].filter((c) => known.has(c));
  if (!cites.length) throw new DraftRejected("It cited none of the findings.");

  const facts = [
    ...d.findings.flatMap((f) => [f.label, f.detail]),
    d.researchSummary ?? "",
    ...d.proofPoints,
    d.pitch,
  ].join(" ");
  const allowed = new Set(numbersIn(facts));
  const unbacked = numbersIn(`${subject} ${body}`).filter((n) => !allowed.has(n));
  if (unbacked.length) throw new DraftRejected(`It used numbers not in the facts: ${unbacked.join(", ")}.`);

  const warnings: string[] = [];
  const n = words(body);
  const [short, long] = d.followUp ? [20, 100] : [45, 150];
  if (n < short) warnings.push(`Short: ${n} words.`);
  if (n > long) warnings.push(`Long: ${n} words. Shorter emails get more replies.`);
  if (subject.length > 70) warnings.push("The subject is long.");
  if (!body.startsWith("Hi {first_name}")) warnings.push("Does not open with “Hi {first_name}”.");
  if (SPAMMY.test(`${subject} ${body}`)) warnings.push("Uses words spam filters dislike; reword before approving.");
  if (/!/.test(subject)) warnings.push("Exclamation mark in the subject.");
  return { subject, body, cites, warnings };
}

/** Findings about what a brand lacks or a rule it breaks. Fine for the AI as context; never the template's opener. */
const GAP = /^(no |not |none|missing|without|breaks a rule|lacks?\b)/i;

/**
 * How good a finding is to open with: something about the brand's products ("455 products, about 11 variants
 * each", "Sofas in 14 fabrics") beats a fact about its tools ("Runs on Shopify").
 */
/** The finding to lead with: the best-ranked one that is not a gap. Also used by the strategist's rules plan. */
export function bestOpener<T extends { label: string }>(findings: T[]): T | undefined {
  return findings
    .filter((x) => !GAP.test(x.label))
    .map((x, i) => ({ x, rank: openerRank(x.label), i }))
    .sort((a, b) => b.rank - a.rank || a.i - b.i)[0]?.x;
}

function openerRank(label: string): number {
  let rank = 0;
  if (/\d/.test(label)) rank += 2;
  if (
    /(product|variant|fabric|colou?r|size|finish|range|collection|design|style|material|glaze|handmade|craft)/i.test(
      label,
    )
  )
    rank += 2;
  if (/^(runs on|uses|built on|accepts|offers cash|cash on delivery|cod\b|whatsapp|sells on|listed on)/i.test(label))
    rank -= 2;
  return rank;
}

const OFFER_LINES: Record<string, string> = {
  configurator:
    "We build 3D product configurators: shoppers turn the product around and try every option before buying, which tends to mean more confident orders and fewer returns.",
  site3d:
    "We build 3D storefronts: product pages where shoppers can turn the product around and see it in their space before buying.",
  automation:
    "We automate the repetitive e-commerce work, such as order updates, cash-on-delivery checks and stock sync, so the team spends less time on it.",
};

/**
 * The email without AI: a fixed template around the brand's best finding. Plain, but every claim in it is a
 * finding with a page behind it.
 */
export function templateDraft(d: DraftInput, offer: string): Draft {
  if (d.followUp) return templateFollowUp(d, d.followUp, offer);
  // Open with something the brand has, not something it lacks: "No 3D viewer" is a reason for us, not a compliment.
  const f = bestOpener(d.findings);
  const opener = f
    ? `I was looking at the {brand} store and noticed this: ${f.label.replace(/\.$/, "")}.`
    : `I came across {brand} while looking at ${d.category ? `${d.category.toLowerCase()} ` : ""}brands selling online.`;
  const body = [
    "Hi {first_name},",
    opener,
    OFFER_LINES[offer] ?? d.pitch,
    "Would it be useful if I sent a short example made for one of your products?",
  ].join("\n\n");
  const subject = offer === "automation" ? "Less manual work at {brand}" : "A 3D view of your products";
  return {
    subject,
    body,
    cites: f ? [f.ref] : [],
    warnings: f ? [] : ["No usable findings for this brand yet: the email is generic. Consider waiting for research."],
  };
}

const OFFER_SHORT: Record<string, string> = {
  configurator: "a 3D configurator",
  site3d: "a 3D storefront",
  automation: "automating the repetitive store work",
};

/** A follow-up without AI: short, polite, and one new finding if there is one. */
function templateFollowUp(d: DraftInput, f: FollowUp, offer: string): Draft {
  const what = OFFER_SHORT[offer] ?? d.offerName;
  if (f.last) {
    return {
      subject: f.subject,
      body: [
        "Hi {first_name},",
        "I won't write again, so this is my last note on this.",
        `If ${what} becomes useful for {brand} later, just reply to this email and I'll pick it up from here.`,
        "Thanks for reading.",
      ].join("\n\n"),
      cites: [],
      warnings: [],
    };
  }
  const fresh = bestOpener(d.findings.filter((x) => !f.usedRefs.includes(x.ref)));
  return {
    subject: f.subject,
    body: [
      "Hi {first_name},",
      fresh
        ? `One more thing I noticed on the {brand} store: ${fresh.label.replace(/\.$/, "")}.`
        : `A short follow-up on my note about ${what} for {brand}.`,
      "If it helps, I can send a short example made for one of your products, with no call needed. Would that be useful?",
    ].join("\n\n"),
    cites: fresh ? [fresh.ref] : [],
    warnings: [],
  };
}
