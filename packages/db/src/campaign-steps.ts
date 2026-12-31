// The sequence a new campaign starts with, before the strategist suggests its own: a first email and two
// follow-ups, 4 and 9 days later. LinkedIn steps are left out because a person has to send them.
import type { CampaignStep } from "./schema/campaigns.js";
import type { Offer } from "./audience.js";

export const DEFAULT_STEPS: Record<Offer, CampaignStep[]> = {
  configurator: [
    { day: 0, channel: "email", goal: "Intro: what a 3D configurator would show for one of their own products" },
    { day: 4, channel: "email", goal: "Follow-up: fewer returns and more confident buyers" },
    { day: 9, channel: "email", goal: "Short last note with a demo link" },
  ],
  site3d: [
    { day: 0, channel: "email", goal: "Intro: what a 3D storefront would add for this brand" },
    { day: 4, channel: "email", goal: "Follow-up: an example from a similar brand" },
    { day: 9, channel: "email", goal: "Short last note with a demo link" },
  ],
  automation: [
    { day: 0, channel: "email", goal: "Intro: the manual order, COD and stock work we would remove" },
    { day: 4, channel: "email", goal: "Follow-up: time saved at a similar brand" },
    { day: 9, channel: "email", goal: "Short last note offering a 20-minute call" },
  ],
};

/** Problems with a sequence, in words; empty when it is fine. Used by the API and the strategist's check. */
export function checkSteps(steps: CampaignStep[]): string[] {
  const problems: string[] = [];
  if (steps.length < 1 || steps.length > 6) problems.push("A sequence has 1 to 6 steps.");
  if (steps[0] && steps[0].day !== 0) problems.push("The first step is on day 0.");
  if (steps[0] && steps[0].channel !== "email") problems.push("The first step is an email.");
  for (let i = 1; i < steps.length; i++) {
    if (steps[i]!.day - steps[i - 1]!.day < 2) problems.push("Leave at least 2 days between steps.");
  }
  if (steps.some((s) => s.day > 45)) problems.push("Keep the whole sequence within 45 days.");
  if (steps.some((s) => !s.goal.trim())) problems.push("Every step needs a goal.");
  return [...new Set(problems)];
}
