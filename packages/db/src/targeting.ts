// What the agents target: the active offers and their ideal customer profiles (ICPs), and the rule
// check that decides whether a brand fits. Editing an ICP in the dashboard changes what this returns,
// so the next agent run selects different brands.
import { and, asc, desc, eq } from "drizzle-orm";
import type { Database, Transaction } from "./client.js";
import { withWorkspace } from "./client.js";
import * as s from "./schema/index.js";
import type { IcpRules } from "./schema/offer.js";

/** The facts about a company that ICP rules look at. Unknown facts are null. */
export interface CompanyFacts {
  domain: string;
  country: "IN" | "AE" | "GB";
  category: string | null;
  platform: "shopify" | "woocommerce" | "magento" | "custom" | "unknown";
  variantsPerProduct: number | null;
  typicalOrderValue: number | null;
  monthlyOrdersEstimate: number | null;
  marketplaces: string[];
}

export interface IcpMatch {
  /** No rule is broken. Rules whose facts are unknown do not count against the brand. */
  matches: boolean;
  /** Rules the brand breaks, in words. */
  failed: string[];
  /** Rules that could not be checked because the fact is not known yet (research fills these in). */
  unknown: string[];
}

const COUNTRY_NAMES = { IN: "India", AE: "UAE", GB: "UK" } as const;
const CURRENCY = { IN: "₹", AE: "AED ", GB: "£" } as const;

const norm = (v: string) => v.trim().toLowerCase();

/** Whether a company fits an ICP's rules, with the reasons. Pure: no database. */
export function matchIcp(rules: IcpRules, c: CompanyFacts): IcpMatch {
  const failed: string[] = [];
  const unknown: string[] = [];

  if (rules.excludeDomains?.some((d) => norm(d) === norm(c.domain))) failed.push("Domain is on the exclusion list");

  if (rules.countries?.length && !rules.countries.includes(c.country)) {
    failed.push(`Country ${COUNTRY_NAMES[c.country]} is not targeted`);
  }

  if (rules.categories?.length) {
    if (!c.category) unknown.push("Category");
    else {
      const cat = norm(c.category);
      const hit = rules.categories.some((r) => cat.includes(norm(r)) || norm(r).includes(cat));
      if (!hit) failed.push(`Category "${c.category}" is not in the list`);
    }
  }

  if (rules.platforms?.length) {
    if (c.platform === "unknown" && !rules.platforms.includes("unknown")) unknown.push("Store platform");
    else if (!rules.platforms.includes(c.platform)) failed.push(`Store platform ${c.platform} is not targeted`);
  }

  if (rules.minVariantsPerProduct != null) {
    if (c.variantsPerProduct == null) unknown.push("Variants per product");
    else if (c.variantsPerProduct < rules.minVariantsPerProduct) {
      failed.push(`${c.variantsPerProduct} variants per product, needs ${rules.minVariantsPerProduct} or more`);
    }
  }

  const minValue = rules.minOrderValue?.[c.country];
  if (minValue != null) {
    if (c.typicalOrderValue == null) unknown.push("Order value");
    else if (c.typicalOrderValue < minValue) {
      failed.push(
        `Order value ${CURRENCY[c.country]}${c.typicalOrderValue.toLocaleString("en-IN")} is under ${CURRENCY[c.country]}${minValue.toLocaleString("en-IN")}`,
      );
    }
  }

  const range = rules.monthlyOrders;
  if (range && (range.min != null || range.max != null)) {
    if (c.monthlyOrdersEstimate == null) unknown.push("Monthly orders");
    else if (range.min != null && c.monthlyOrdersEstimate < range.min) {
      failed.push(`About ${c.monthlyOrdersEstimate} orders a month, needs ${range.min} or more`);
    } else if (range.max != null && c.monthlyOrdersEstimate > range.max) {
      failed.push(`About ${c.monthlyOrdersEstimate} orders a month, more than ${range.max}`);
    }
  }

  if (rules.needsMarketplace && c.marketplaces.length === 0) failed.push("Not on any marketplace");

  return { matches: failed.length === 0, failed, unknown };
}

export interface Targeting {
  service: {
    id: string;
    name: string;
    offer: "configurator" | "site3d" | "automation";
    pitch: string;
    proofPoints: string[];
    startingPriceInr: number | null;
  };
  icps: { id: string; name: string; rules: IcpRules }[];
}

/** The active lead offers with their active ICPs: what the agents should look for next. */
export async function loadTargeting(db: Database, workspaceId: string): Promise<Targeting[]> {
  return withWorkspace(db, workspaceId, async (tx) => {
    const services = await tx
      .select()
      .from(s.services)
      .where(and(eq(s.services.active, true), eq(s.services.isLeadOffer, true)))
      .orderBy(asc(s.services.name));
    const icps = await tx.select().from(s.icps).where(eq(s.icps.active, true)).orderBy(desc(s.icps.updatedAt));
    return services
      .filter((sv) => sv.offer)
      .map((sv) => ({
        service: {
          id: sv.id,
          name: sv.name,
          offer: sv.offer!,
          pitch: sv.pitch,
          proofPoints: sv.proofPoints,
          startingPriceInr: sv.startingPriceInr,
        },
        icps: icps.filter((i) => i.serviceId === sv.id).map((i) => ({ id: i.id, name: i.name, rules: i.rules })),
      }));
  });
}

/** The company facts matchIcp needs, for every company in the workspace. Call inside withWorkspace. */
export function companyFacts(tx: Transaction) {
  return tx
    .select({
      id: s.companies.id,
      name: s.companies.name,
      domain: s.companies.domain,
      country: s.companies.country,
      category: s.companies.category,
      platform: s.companies.platform,
      variantsPerProduct: s.companies.variantsPerProduct,
      typicalOrderValue: s.companies.typicalOrderValue,
      monthlyOrdersEstimate: s.companies.monthlyOrdersEstimate,
      marketplaces: s.companies.marketplaces,
    })
    .from(s.companies);
}
