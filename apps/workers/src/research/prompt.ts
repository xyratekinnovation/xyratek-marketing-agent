// The research prompt and the check on its answer. The model gets public page text only and must cite
// one of the pages it was given for every finding; anything else is dropped.
import { z } from "@xyratek/config/env";
import { redact, type Page } from "./pages.js";

export type Offer = "configurator" | "site3d" | "automation";

export interface OfferBrief {
  offer: Offer;
  name: string;
  pitch: string;
}

export interface KnownFacts {
  name: string;
  domain: string;
  country: string;
  platform: string;
  facts: string[];
}

export function buildPrompt(brand: KnownFacts, offers: OfferBrief[], pages: Page[]) {
  const system = [
    "You research direct-to-consumer brands for Xyratek, a studio that sells these services:",
    ...offers.map((o) => `- ${o.offer}: ${o.name}. ${o.pitch}`),
    "",
    "Read the brand's public web pages below and answer with JSON only, no other text, in this shape:",
    '{"summary": string, "category": string, "findings": [{"label": string, "detail": string, "source": string, "supports": string[]}]}',
    "",
    "Rules:",
    "- summary: two or three plain sentences on what the brand sells, to whom, and how it sells online.",
    '- category: two or three words, e.g. "Home decor" or "Fine jewellery".',
    "- findings: up to 6 facts that suggest whether the brand needs one of the services. Each label under 80 characters, each detail one sentence.",
    "- source must be exactly one of the page URLs given. Only state what the page says; never guess.",
    `- supports lists the services the finding argues for, from: ${offers.map((o) => o.offer).join(", ")}. Empty if none.`,
    "- Never include the names, emails or phone numbers of people.",
  ].join("\n");
  const user = [
    `Brand: ${brand.name} (${brand.domain}), ${brand.country}. Store platform: ${brand.platform}.`,
    brand.facts.length ? `Already known from the website: ${brand.facts.join("; ")}.` : "",
    "",
    ...pages.map((p, i) => `--- Page ${i + 1}: ${p.url}\n${p.text}`),
  ].join("\n");
  return { system, user };
}

const findingSchema = z.object({
  label: z.string().trim().min(3).max(120),
  detail: z.string().trim().max(400).default(""),
  source: z.string().trim(),
  supports: z.array(z.string()).default([]),
});
const answerSchema = z.object({
  summary: z.string().trim().min(20).max(1200),
  category: z.string().trim().max(60).optional(),
  findings: z.array(z.unknown()).default([]),
});

export interface Research {
  summary: string;
  category: string | null;
  findings: { label: string; detail: string; sourceUrl: string; supports: Offer[] }[];
  /** Findings dropped for citing a page that was not given, or for bad shape. */
  dropped: number;
}

/** Parses and checks the model's answer. Throws if there is no usable summary. */
export function checkAnswer(text: string, pages: Page[], offers: Offer[]): Research {
  const json = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const start = json.indexOf("{");
  const end = json.lastIndexOf("}");
  const parsed = answerSchema.parse(JSON.parse(json.slice(start, end + 1)));
  const allowed = new Map(pages.map((p) => [p.url.replace(/\/$/, ""), p.url]));
  const findings: Research["findings"] = [];
  let dropped = 0;
  for (const raw of parsed.findings.slice(0, 10)) {
    const f = findingSchema.safeParse(raw);
    const source = f.success ? allowed.get(f.data.source.replace(/\/$/, "")) : undefined;
    if (!f.success || !source || findings.length >= 6) {
      dropped++;
      continue;
    }
    findings.push({
      label: redact(f.data.label),
      detail: redact(f.data.detail),
      sourceUrl: source,
      supports: f.data.supports.filter((s): s is Offer => (offers as string[]).includes(s)),
    });
  }
  return {
    summary: redact(parsed.summary),
    category: parsed.category ? redact(parsed.category).slice(0, 60) : null,
    findings,
    dropped,
  };
}
