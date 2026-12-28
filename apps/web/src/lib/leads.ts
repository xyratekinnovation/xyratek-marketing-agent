// Shapes the Leads and Company 360 screens need, built from the API or from sample data.
// Pure: safe in client components and the static preview.
import type { Schemas } from "@xyratek/api-client";
import { companies, COUNTRIES, deals, drafts, OFFERS, replies } from "@/lib/mock-data";
import { PLATFORM_NAMES } from "@/lib/services";
import type { Country, LeadStatus, Offer, Tier } from "@/lib/types";

export const OFFER_KEYS: Offer[] = ["configurator", "site3d", "automation"];

export interface LeadQuery {
  country?: Country;
  offer?: Offer;
  tier?: Tier;
  status?: LeadStatus;
  q?: string;
  sort: "fit" | "newest" | "name";
  offset: number;
}

export const PAGE_SIZE = 100;

export interface LeadRow {
  id: string;
  companyId: string;
  name: string;
  domain: string;
  country: Country;
  city: string | null;
  category: string | null;
  platform: string;
  /** Latest score per offer; null when not scored yet. */
  fit: Record<Offer, number | null>;
  recommended: Offer | null;
  tier: Tier | null;
  status: LeadStatus;
  owner: string | null;
  doNotContact: boolean;
  addedOn: string;
}

export interface LeadsData {
  rows: LeadRow[];
  /** Matching leads before paging. */
  total: number;
  query: LeadQuery;
  notice?: string;
  /** Sample data: filtered in the browser, nothing can be saved. */
  sample?: boolean;
}

/** Reads the URL's search parameters into a query, ignoring anything unknown. */
export function parseLeadQuery(params: Record<string, string | string[] | undefined>): LeadQuery {
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const pick = <T extends string>(k: string, allowed: readonly T[]) =>
    allowed.includes(one(k) as T) ? (one(k) as T) : undefined;
  const offset = Number(one("offset"));
  return {
    country: pick("country", ["IN", "AE", "GB"] as const),
    offer: pick("offer", OFFER_KEYS),
    tier: pick("tier", ["A", "B", "C"] as const),
    status: pick("status", [
      "discovered",
      "researched",
      "qualified",
      "drafted",
      "approved",
      "in_sequence",
      "replied",
      "meeting",
      "closed",
    ] as const),
    q: one("q")?.trim().slice(0, 100) || undefined,
    sort: pick("sort", ["fit", "newest", "name"] as const) ?? "fit",
    offset: Number.isInteger(offset) && offset > 0 ? offset : 0,
  };
}

/** The query as URL search parameters, leaving out defaults. */
export function leadQueryString(q: LeadQuery) {
  const p = new URLSearchParams();
  for (const k of ["country", "offer", "tier", "status", "q"] as const) if (q[k]) p.set(k, q[k]!);
  if (q.sort !== "fit") p.set("sort", q.sort);
  if (q.offset) p.set("offset", String(q.offset));
  const s = p.toString();
  return s ? `?${s}` : "";
}

const fitOf = (r: LeadRow) => (r.recommended ? (r.fit[r.recommended] ?? -1) : -1);

/** Sample mode: the same filters and sorts, applied in the browser. */
export function sampleLeads(query: LeadQuery, notice?: string): LeadsData {
  const all: LeadRow[] = companies.map((c) => ({
    id: c.id,
    companyId: c.id,
    name: c.name,
    domain: c.domain,
    country: c.country,
    city: c.city,
    category: c.category,
    platform: c.platform,
    fit: c.fit,
    recommended: c.recommended,
    tier: c.tier,
    status: c.status,
    owner: c.owner,
    doNotContact: false,
    addedOn: c.addedOn,
  }));
  const text = query.q?.toLowerCase();
  const rows = all
    .filter(
      (r) =>
        (!query.country || r.country === query.country) &&
        (!query.offer || r.recommended === query.offer) &&
        (!query.tier || r.tier === query.tier) &&
        (!query.status || r.status === query.status) &&
        (!text || [r.name, r.domain, r.city, r.category].some((x) => x?.toLowerCase().includes(text))),
    )
    .sort((a, b) =>
      query.sort === "name"
        ? a.name.localeCompare(b.name)
        : query.sort === "newest"
          ? b.addedOn.localeCompare(a.addedOn)
          : fitOf(b) - fitOf(a),
    );
  return { rows, total: rows.length, query: { ...query, offset: 0 }, notice, sample: true };
}

export function leadsFromApi(res: Schemas["LeadListResponse"], query: LeadQuery): LeadsData {
  return {
    total: res.total,
    query,
    rows: res.data.map((r) => ({
      id: r.id,
      companyId: r.companyId,
      name: r.name,
      domain: r.domain,
      country: r.country,
      city: r.city,
      category: r.category,
      platform: PLATFORM_NAMES[r.platform],
      fit: r.fit,
      recommended: r.recommendedOffer,
      tier: r.tier,
      status: r.status,
      owner: r.ownerName,
      doNotContact: r.doNotContact,
      addedOn: r.addedAt.slice(0, 10),
    })),
  };
}

/* ---------- Company 360 ---------- */

export interface CompanyView {
  id: string;
  /** The lead ids behind this brand, for actions. */
  leadIds: string[];
  name: string;
  domain: string;
  country: Country;
  description: string;
  tier: Tier | null;
  status: LeadStatus | null;
  owner: string | null;
  doNotContact: boolean;
  fit: Record<Offer, number | null>;
  recommended: Offer | null;
  pitch: { title: string; text: string } | null;
  /** Why each offer scored what it did. */
  reasons: Partial<Record<Offer, string[]>>;
  scoredBy: string | null;
  signals: {
    id: string;
    label: string;
    detail: string;
    source: string;
    seen: string;
    supports: Offer[];
    origin: string;
  }[];
  /** The research agent's summary; null in sample data or before research. */
  research: { summary: string | null; researchedAt: string | null; status: string | null; model: string | null } | null;
  contacts: {
    id: string;
    name: string;
    title: string | null;
    email: string | null;
    basis: string;
    blocked: boolean;
    verified: "valid" | "risky" | "unverified" | "invalid";
  }[];
  facts: [string, string][];
  timeline: { date: string; text: string }[];
  deal?: { stage: string; valueInr: number; nextStep: string; due: string };
  hasDraft: boolean;
  /** The store crawler's last read of the website; null in sample data. */
  websiteCheck: { checkedAt: string | null; status: string | null; note: string | null; requested: boolean } | null;
  sample?: boolean;
}

const yesNo = (v: boolean | null, yes = "Yes") => (v == null ? "Not known yet" : v ? yes : "No");
const BASIS: Record<string, string> = {
  legitimate_interest: "Legitimate interest",
  consent: "Consent",
  blocked_consent_required: "Blocked: consent required",
};
const money = (amount: number, currency: string | null, country: Country) => {
  const symbol =
    currency === "INR" || (!currency && country === "IN") ? "₹" : currency === "GBP" ? "£" : `${currency ?? "AED"} `;
  return `${symbol}${amount.toLocaleString(country === "IN" ? "en-IN" : "en-GB")}`;
};

export function sampleCompany(id: string): CompanyView | null {
  const c = companies.find((x) => x.id === id);
  if (!c) return null;
  const deal = deals.find((d) => d.companyId === c.id);
  const draft = drafts.find((d) => d.companyId === c.id);
  const reply = replies.find((r) => r.companyId === c.id);
  return {
    id: c.id,
    leadIds: [c.id],
    name: c.name,
    domain: c.domain,
    country: c.country,
    description: `${c.category} brand in ${c.city}, ${COUNTRIES[c.country].name}. ${c.domain}`,
    tier: c.tier,
    status: c.status,
    owner: c.owner,
    doNotContact: false,
    fit: c.fit,
    recommended: c.recommended,
    pitch: { title: OFFERS[c.recommended].label, text: OFFERS[c.recommended].pitch },
    reasons: {},
    scoredBy: "sample",
    signals: c.signals.map((s, i) => ({ id: String(i), ...s, origin: "sample" })),
    research: null,
    contacts: c.contacts.map((p) => ({
      id: p.id,
      name: p.name,
      title: p.title,
      email: null,
      basis: p.basis,
      blocked: p.basis.startsWith("Blocked"),
      verified: p.verified,
    })),
    facts: [
      ["Store platform", c.platform],
      ["Products", `${c.skuCount}, about ${c.variantsPerProduct} variants each`],
      ["Typical order", money(c.aov, null, c.country)],
      ["Orders a month (est.)", c.monthlyOrders.toLocaleString("en-IN")],
      ["Team size", c.employees],
      ["Marketplaces", c.marketplaces.length ? c.marketplaces.join(", ") : "None found"],
      ["3D or AR viewer", c.hasAR ? "Yes, basic" : "No"],
      ["Cash on delivery", c.cod ? "Yes" : "No"],
      ["WhatsApp chat", c.whatsapp ? "Yes" : "No"],
    ],
    timeline: [
      { date: c.addedOn, text: "Found by the Lead Generation agent from the licensed data provider" },
      { date: "2026-12-02", text: `Research agent read the storefront and logged ${c.signals.length} signals` },
      { date: "2026-12-03", text: `Qualified as tier ${c.tier}; recommended offer: ${OFFERS[c.recommended].label}` },
      ...(draft ? [{ date: "2026-12-10", text: "First email drafted; waiting in the review queue" }] : []),
      ...(c.lastTouch ? [{ date: c.lastTouch, text: "Email 1 sent from priya@xyratek-studio.example" }] : []),
      ...(reply ? [{ date: reply.receivedAt.slice(0, 10), text: `Reply classified as "${reply.intent}"` }] : []),
      ...(deal ? [{ date: deal.due, text: `Pipeline: ${deal.stage}` }] : []),
    ].sort((a, b) => b.date.localeCompare(a.date)),
    deal: deal && { stage: deal.stage, valueInr: deal.valueInr, nextStep: deal.nextStep, due: deal.due },
    hasDraft: Boolean(draft),
    websiteCheck: null,
    sample: true,
  };
}

export function companyFromApi(c: Schemas["CompanyDto"]): CompanyView {
  // One brand can be a lead for several ICPs; the first with a recommended offer leads the page.
  const lead = c.leads.find((l) => l.recommendedOffer) ?? c.leads[0];
  const fit: Record<Offer, number | null> = { configurator: null, site3d: null, automation: null };
  const reasons: Partial<Record<Offer, string[]>> = {};
  for (const s of lead?.scores ?? []) {
    fit[s.offer] = s.score;
    reasons[s.offer] = s.reasons;
  }
  const n = (v: number | null, words: string) => (v == null ? "Not known yet" : `${v.toLocaleString("en-IN")}${words}`);
  return {
    id: c.id,
    leadIds: c.leads.map((l) => l.id),
    name: c.name,
    domain: c.domain,
    country: c.country,
    description: `${c.category ? `${c.category} brand` : "Brand"} in ${c.city ? `${c.city}, ` : ""}${COUNTRIES[c.country].name}. ${c.domain}`,
    tier: lead?.tier ?? null,
    status: lead?.status ?? null,
    owner: lead?.ownerName ?? null,
    doNotContact: c.doNotContact,
    fit,
    recommended: lead?.recommendedOffer ?? null,
    pitch: c.pitch ? { title: c.pitch.serviceName, text: c.pitch.pitch } : null,
    reasons,
    scoredBy: lead?.scores[0]?.modelVersion ?? null,
    signals: c.signals.map((s) => ({
      id: s.id,
      label: s.label,
      detail: s.detail,
      source: s.sourceUrl,
      seen: s.seenAt.slice(0, 10),
      supports: s.supports,
      origin: s.origin,
    })),
    research: c.research,
    contacts: c.contacts.map((p) => ({
      id: p.id,
      name: p.name,
      title: p.title,
      email: p.email,
      basis: BASIS[p.lawfulBasis] ?? p.lawfulBasis,
      blocked: p.lawfulBasis === "blocked_consent_required",
      verified: p.emailStatus as CompanyView["contacts"][number]["verified"],
    })),
    facts: [
      ["Store platform", PLATFORM_NAMES[c.platform]],
      [
        "Products",
        c.skuCount == null
          ? "Not known yet"
          : `${c.skuCount}${c.variantsPerProduct ? `, about ${c.variantsPerProduct} variants each` : ""}`,
      ],
      [
        "Typical order",
        c.typicalOrderValue == null ? "Not known yet" : money(c.typicalOrderValue, c.currency, c.country),
      ],
      ["Orders a month (est.)", n(c.monthlyOrdersEstimate, "")],
      ["Team size", c.employeesRange ?? "Not known yet"],
      [
        "Marketplaces",
        c.marketplaces.length
          ? c.marketplaces.join(", ")
          : c.websiteCheck.status === "ok"
            ? "None found"
            : "Not known yet",
      ],
      ["3D or AR viewer", yesNo(c.hasArViewer)],
      ["Cash on delivery", yesNo(c.offersCod)],
      ["WhatsApp chat", yesNo(c.hasWhatsapp)],
    ],
    timeline: c.timeline.map((t) => ({ date: t.at.slice(0, 10), text: t.text })),
    hasDraft: false,
    websiteCheck: c.websiteCheck,
  };
}
