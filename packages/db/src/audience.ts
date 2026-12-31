// Who a campaign reaches: brands scored for its offer, in its countries, tiers and categories, that fit its
// ideal customer profile and can lawfully be contacted. Shared by the API (preview, create, refresh) and the
// strategist agent, so the count a person sees is the audience that gets planned.
import { sql } from "drizzle-orm";
import type { Transaction } from "./client.js";
import type { IcpRules } from "./schema/offer.js";
import { matchIcp } from "./targeting.js";

export type Offer = "configurator" | "site3d" | "automation";
export type Country = "IN" | "AE" | "GB";
export type Tier = "A" | "B" | "C";

export interface AudienceFilters {
  offer: Offer;
  countries: Country[];
  tiers: Tier[];
  /** Empty: every category. Matched either way round, like ICP categories. */
  categories: string[];
  /** When set, brands must also fit this ICP's rules. */
  icpRules?: IcpRules | null;
  /** Brands already in this campaign do not count as "in another campaign". */
  campaignId?: string;
}

export interface AudienceBrand {
  companyId: string;
  leadId: string;
  name: string;
  domain: string;
  country: Country;
  category: string | null;
  platform: string;
  score: number;
  tier: Tier;
  /** The first reason behind the score, in words. */
  topReason: string | null;
  researchSummary: string | null;
}

/** Why matching brands were left out. Each brand counts once, under the first reason that applies. */
export interface AudienceSkipped {
  doNotContact: number;
  /** Already replied, in a meeting or closed: a person is talking to them. */
  alreadyTalking: number;
  inOtherCampaign: number;
  /** No contact with a usable email and a lawful basis (e.g. UK sole traders without consent). */
  noContact: number;
  icpMismatch: number;
}

export interface Audience {
  brands: AudienceBrand[];
  /** Brands that fit but are beyond the size limit. */
  overLimit: number;
  skipped: AudienceSkipped;
}

/** The most brands one campaign plans at a time. At 15 a day this is months of sending. */
export const AUDIENCE_LIMIT = 500;

export const tierFor = (score: number): Tier => (score >= 75 ? "A" : score >= 55 ? "B" : "C");

const norm = (v: string) => v.trim().toLowerCase();
export const categoryMatches = (category: string | null, wanted: string[]) =>
  !wanted.length ||
  (category != null && wanted.some((w) => norm(category).includes(norm(w)) || norm(w).includes(norm(category))));

/** Runs inside withWorkspace. Highest score first; ties by name. */
export async function selectAudience(tx: Transaction, f: AudienceFilters): Promise<Audience> {
  if (!f.countries.length || !f.tiers.length) {
    return { brands: [], overLimit: 0, skipped: emptySkipped() };
  }
  const rows = await tx.execute<{
    company_id: string;
    lead_id: string;
    name: string;
    domain: string;
    country: Country;
    category: string | null;
    platform: string;
    variants_per_product: number | null;
    typical_order_value: number | null;
    monthly_orders_estimate: number | null;
    marketplaces: string[];
    research_summary: string | null;
    score: number;
    reasons: { text: string }[];
    lead_status: string;
    do_not_contact: boolean;
    contactable: boolean;
    other_campaign: boolean;
  }>(sql`
    with latest as (
      select distinct on (ls.lead_id) ls.lead_id, ls.score, ls.reasons
      from lead_scores ls
      where ls.offer = ${f.offer}
      order by ls.lead_id, ls.created_at desc
    ),
    best as (
      select distinct on (l.company_id) l.company_id, l.id as lead_id, l.status, latest.score, latest.reasons
      from leads l join latest on latest.lead_id = l.id
      order by l.company_id, latest.score desc, l.created_at
    )
    select c.id as company_id, best.lead_id, c.name, c.domain, c.country, c.category, c.platform,
      c.variants_per_product, c.typical_order_value, c.monthly_orders_estimate, c.marketplaces,
      c.research_summary, best.score, best.reasons, best.status as lead_status,
      exists (select 1 from suppressions s where s.kind = 'domain' and s.value = c.domain) as do_not_contact,
      exists (
        select 1 from contacts p
        where p.company_id = c.id and p.email is not null and p.email_status <> 'invalid'
          and p.lawful_basis <> 'blocked_consent_required'
          and not exists (select 1 from suppressions s where s.kind = 'email' and s.value = p.email)
      ) as contactable,
      exists (
        select 1 from campaign_leads cl join campaigns k on k.id = cl.campaign_id
        where cl.company_id = c.id and cl.status in ('planned', 'in_sequence') and k.status <> 'completed'
          and k.id is distinct from ${f.campaignId ?? null}::uuid
      ) as other_campaign
    from best join companies c on c.id = best.company_id
    where c.country::text in (${sql.join(
      f.countries.map((x) => sql`${x}`),
      sql`, `,
    )})
    order by best.score desc, c.name
  `);

  const skipped = emptySkipped();
  const brands: AudienceBrand[] = [];
  for (const r of rows) {
    const tier = tierFor(r.score);
    if (!f.tiers.includes(tier) || !categoryMatches(r.category, f.categories)) continue;
    if (f.icpRules) {
      const fit = matchIcp(f.icpRules, {
        domain: r.domain,
        country: r.country,
        category: r.category,
        platform: r.platform as never,
        variantsPerProduct: r.variants_per_product,
        typicalOrderValue: r.typical_order_value,
        monthlyOrdersEstimate: r.monthly_orders_estimate,
        marketplaces: r.marketplaces ?? [],
      });
      if (!fit.matches) {
        skipped.icpMismatch++;
        continue;
      }
    }
    if (r.do_not_contact) skipped.doNotContact++;
    else if (["replied", "meeting", "closed"].includes(r.lead_status)) skipped.alreadyTalking++;
    else if (r.other_campaign) skipped.inOtherCampaign++;
    else if (!r.contactable) skipped.noContact++;
    else
      brands.push({
        companyId: r.company_id,
        leadId: r.lead_id,
        name: r.name,
        domain: r.domain,
        country: r.country,
        category: r.category,
        platform: r.platform,
        score: r.score,
        tier,
        topReason: r.reasons?.[0]?.text ?? null,
        researchSummary: r.research_summary,
      });
  }
  return {
    brands: brands.slice(0, AUDIENCE_LIMIT),
    overLimit: Math.max(0, brands.length - AUDIENCE_LIMIT),
    skipped,
  };
}

const emptySkipped = (): AudienceSkipped => ({
  doNotContact: 0,
  alreadyTalking: 0,
  inOtherCampaign: 0,
  noContact: 0,
  icpMismatch: 0,
});
