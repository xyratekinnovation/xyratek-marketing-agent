// Shapes the Campaigns screens need, from the API or from sample data. Pure: safe in client components and
// the static preview.
import type { Schemas } from "@xyratek/api-client";
import { campaigns as mockCampaigns, OFFERS } from "@/lib/mock-data";
import type { Country, Offer, Tier } from "@/lib/types";

export type CampaignSummary = Schemas["CampaignSummaryDto"];
export type Campaign = Schemas["CampaignDto"];
export type CampaignBrand = Schemas["CampaignBrandDto"];
export type CampaignStep = Schemas["CampaignStepDto"];
export type CampaignOptions = Schemas["CampaignOptionsDto"];
export type CampaignMessage = Schemas["CampaignMessageDto"];
export type CampaignGate = Schemas["CampaignGateDto"];
export type AudiencePreview = Schemas["CampaignPreviewDto"];
export type AudienceSettings = Schemas["CampaignAudienceBody"] & {
  offer: Offer;
  countries: Country[];
  tiers: Tier[];
  categories: string[];
};

export const CHANNEL_WORDS: Record<CampaignStep["channel"], string> = {
  email: "Email",
  linkedin_task: "LinkedIn task",
};

export const STATUS_WORDS: Record<CampaignSummary["status"], string> = {
  draft: "Draft",
  active: "Sending",
  paused: "Paused",
  completed: "Finished",
};

/** Why brands that fit were left out, in words, for the preview. */
export const SKIP_WORDS: Record<keyof AudiencePreview["skipped"], string> = {
  doNotContact: "on the do-not-contact list",
  alreadyTalking: "already talking to us (replied, meeting or closed)",
  inOtherCampaign: "already planned in another campaign",
  noContact: "no contact we may email (missing email, or UK sole trader without consent)",
  icpMismatch: "do not fit the ideal customer profile",
};

/** Sending numbers, shown only for sample campaigns until sending is built (PR 23). */
export interface SampleStats {
  sent: number;
  replies: number;
  positive: number;
  meetings: number;
  bounces: number;
}

export interface CampaignsData {
  campaigns: (CampaignSummary & { stats?: SampleStats })[];
  notice?: string;
  sample?: boolean;
}

const sampleChannel = (c: string): CampaignStep["channel"] => (c.startsWith("LinkedIn") ? "linkedin_task" : "email");

export function sampleCampaigns(notice?: string): CampaignsData {
  return {
    sample: true,
    notice,
    campaigns: mockCampaigns.map((c) => ({
      id: c.id,
      name: c.name,
      offer: c.offer,
      icpName: null,
      countries: c.countries,
      tiers: ["A", "B"],
      categories: c.categories,
      status:
        c.status === "Active"
          ? "active"
          : c.status === "Paused"
            ? "paused"
            : c.status === "Completed"
              ? "completed"
              : "draft",
      steps: c.steps.map((s) => ({ day: s.day, channel: sampleChannel(s.channel), goal: s.label })),
      dailyCap: c.dailyCap,
      brands: c.leads,
      planPending: false,
      createdByName: null,
      createdAt: c.startedOn ?? "2026-12-01",
      stats: { sent: c.sent, replies: c.replies, positive: c.positive, meetings: c.meetings, bounces: c.bounces },
    })),
  };
}

/** Options for the New campaign wizard in the preview, where nothing is saved. */
export function sampleOptions(): CampaignOptions {
  const steps = (offer: Offer): CampaignStep[] => [
    { day: 0, channel: "email", goal: `Intro: ${OFFERS[offer].pitch}` },
    { day: 4, channel: "email", goal: "Follow-up with an example from a similar brand" },
    { day: 9, channel: "email", goal: "Short last note with a demo link" },
  ];
  return {
    offers: (Object.keys(OFFERS) as Offer[]).map((offer) => ({
      offer,
      name: OFFERS[offer].label,
      pitch: OFFERS[offer].pitch,
      defaultSteps: steps(offer),
    })),
    icps: [],
    categories: ["Furniture", "Jewellery", "Home decor", "Fashion", "Beauty and skincare"],
    maxDailyCap: 100,
  };
}

/** Problems with a sequence, in words. Same rules as the API (checkSteps in @xyratek/db). */
export function stepProblems(steps: CampaignStep[]): string[] {
  const problems: string[] = [];
  if (steps.length < 1 || steps.length > 6) problems.push("A sequence has 1 to 6 steps.");
  if (steps[0] && steps[0].day !== 0) problems.push("The first step is on day 0.");
  if (steps[0] && steps[0].channel !== "email") problems.push("The first step is an email.");
  for (let i = 1; i < steps.length; i++) {
    if (steps[i]!.day - steps[i - 1]!.day < 2) problems.push("Leave at least 2 days between steps.");
  }
  if (steps.some((s) => s.day > 45)) problems.push("Keep the whole sequence within 45 days.");
  if (steps.some((s) => s.goal.trim().length < 3)) problems.push("Every step needs a goal.");
  return [...new Set(problems)];
}

export const sameSteps = (a: CampaignStep[], b: CampaignStep[]) => JSON.stringify(a) === JSON.stringify(b);

/** About how many sending days it takes to send every first email. */
export const sendingDays = (brands: number, cap: number) => (brands && cap ? Math.ceil(brands / cap) : 0);

/** Who wrote an email, in words. */
export const draftedByWords = (model: string) =>
  model.startsWith("template")
    ? "Plain template (no AI)"
    : `Written by ${model.split("+")[1] ?? "AI"}, checked against the findings`;
