// Shapes the Review queue needs, from the API or from sample data. Pure: safe in client components and the
// static preview.
import type { Schemas } from "@xyratek/api-client";
import { campaigns, companyById, drafts } from "@/lib/mock-data";

export type ReviewItem = Schemas["ReviewItemDto"];
export type RejectReason = "wrong_facts" | "wrong_person" | "tone" | "not_a_fit" | "do_not_contact" | "other";

/** Reasons a reviewer can give, what each does, in the order shown. */
export const REJECT_REASONS: { value: RejectReason; label: string; effect: string }[] = [
  { value: "wrong_facts", label: "Facts wrong or unsupported", effect: "The next brand in line is drafted instead." },
  { value: "wrong_person", label: "Wrong person", effect: "Fix the contact in Leads; the next brand is drafted." },
  { value: "tone", label: "Tone is off", effect: "The next brand in line is drafted instead." },
  { value: "not_a_fit", label: "Brand is not a fit", effect: "The brand is taken out of this campaign." },
  {
    value: "do_not_contact",
    label: "Do not contact this brand",
    effect: "The brand goes on the do-not-contact list and out of the campaign.",
  },
  { value: "other", label: "Other", effect: "The next brand in line is drafted instead." },
];

/** The sample drafts in the review shape, for the preview and when the API is not reachable. */
export function sampleReview(): { items: ReviewItem[]; total: number } {
  const items: ReviewItem[] = drafts.map((d) => {
    const c = companyById(d.companyId);
    const p = c.contacts.find((x) => x.id === d.contactId);
    const k = campaigns.find((x) => x.id === d.campaignId);
    const risky = p?.verified === "risky";
    const blocked = p?.basis.startsWith("Blocked") ?? false;
    return {
      id: d.id,
      campaignId: d.campaignId,
      campaignName: k?.name ?? "Sample campaign",
      offer: d.offer,
      step: Math.max(0, d.step - 1),
      stepGoal: k?.steps[Math.max(0, d.step - 1)]?.label ?? "First email",
      companyId: c.id,
      brand: c.name,
      domain: c.domain,
      country: c.country,
      category: c.category,
      score: c.fit[d.offer],
      tier: c.tier,
      angle: d.reasoning[0] ?? null,
      contact: p ? { name: p.name, title: p.title, email: p.email } : null,
      subject: d.subject,
      body: d.body,
      citations: d.citedSignals.flatMap((i) => {
        const s = c.signals[i];
        return s ? [{ label: s.label, sourceUrl: s.source }] : [];
      }),
      warnings: [],
      checks: [
        risky
          ? { ok: false, label: "Email may bounce (risky). Check it before approving." }
          : { ok: true, label: "Email verified" },
        blocked
          ? { ok: false, label: "Needs consent: this person may not be emailed (for example a UK sole trader)." }
          : { ok: true, label: `Lawful basis: ${p?.basis ?? "legitimate interest"}` },
        { ok: true, label: "Not on the do-not-contact list" },
        { ok: true, label: "Opt-out line is in place" },
      ],
      model: "template-v1",
      createdAt: d.createdAt,
    };
  });
  return { items, total: items.length };
}
