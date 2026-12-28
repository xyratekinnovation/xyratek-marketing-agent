// Shapes the Services screen needs, how to build them from the API or from sample data, and how to
// describe ICP rules in words. Pure: safe in client components and the static preview.
import type { ApiService } from "@xyratek/api-client";
import { otherServices, services } from "@/lib/mock-data";
import type { Offer } from "@/lib/types";

export type Country = "IN" | "AE" | "GB";
export type Platform = "shopify" | "woocommerce" | "magento" | "custom" | "unknown";

/** Same shape as IcpRules in @xyratek/db; the API checks it. */
export interface Rules {
  countries?: Country[];
  categories?: string[];
  platforms?: Platform[];
  minVariantsPerProduct?: number;
  minOrderValue?: Partial<Record<Country, number>>;
  monthlyOrders?: { min?: number; max?: number };
  needsMarketplace?: boolean;
  requiredSignals?: string[];
  exclude?: string[];
  excludeDomains?: string[];
  targetRoles?: string[];
  notes?: string;
}

export interface Icp {
  id: string;
  name: string;
  rules: Rules;
  active: boolean;
}

export interface ServiceCard {
  id: string;
  name: string;
  /** Set for the three launch offers. */
  offer: Offer | null;
  pitch: string;
  startingAtInr: number | null;
  proof: string[];
  isLeadOffer: boolean;
  active: boolean;
  icps: Icp[];
}

export interface ServicesData {
  /** Lead offers with an offer type: the cards the agents prospect for. */
  leadServices: ServiceCard[];
  /** Everything else, including switched-off services. */
  otherServices: ServiceCard[];
  /** Shown above the cards, for example when the API is offline and sample data is shown instead. */
  notice?: string;
  /** True when this is sample data, so nothing can be saved. */
  sample?: boolean;
}

export function sampleServices(notice?: string): ServicesData {
  return {
    leadServices: services.map(({ id, name, offer, startingAtInr, proof, icp, rules }) => ({
      id,
      name,
      offer,
      pitch: icp,
      startingAtInr,
      proof,
      isLeadOffer: true,
      active: true,
      icps: [{ id: `${id}_icp`, name: `${name}: D2C India, UAE, UK`, rules, active: true }],
    })),
    otherServices: otherServices.map((name, i) => ({
      id: `other_${i}`,
      name,
      offer: null,
      pitch: "",
      startingAtInr: null,
      proof: [],
      isLeadOffer: false,
      active: true,
      icps: [],
    })),
    notice,
    sample: true,
  };
}

export function servicesFromApi(rows: ApiService[]): ServicesData {
  const leadServices: ServiceCard[] = [];
  const others: ServiceCard[] = [];
  for (const row of rows) {
    const card: ServiceCard = {
      id: row.id,
      name: row.name,
      offer: row.offer,
      pitch: row.pitch,
      startingAtInr: row.startingPriceInr,
      proof: row.proofPoints,
      isLeadOffer: row.isLeadOffer,
      active: row.active,
      icps: row.icps.map((i) => ({ id: i.id, name: i.name, rules: i.rules as Rules, active: i.active })),
    };
    (row.isLeadOffer && row.offer && row.active ? leadServices : others).push(card);
  }
  return { leadServices, otherServices: others };
}

export const COUNTRY_NAMES: Record<Country, string> = { IN: "India", AE: "UAE", GB: "UK" };
export const CURRENCY: Record<Country, string> = { IN: "₹", AE: "AED ", GB: "£" };
export const PLATFORM_NAMES: Record<Platform, string> = {
  shopify: "Shopify",
  woocommerce: "WooCommerce",
  magento: "Magento",
  custom: "Custom build",
  unknown: "Not yet known",
};

const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}`);
const num = (n: number) => n.toLocaleString("en-IN");

/** The rules as label and sentence pairs, in the order a person reads them. Unset rules are left out. */
export function describeRules(r: Rules): [string, string][] {
  const out: [string, string][] = [];
  if (r.countries?.length) out.push(["Countries", andList(r.countries.map((c) => COUNTRY_NAMES[c]))]);
  if (r.categories?.length) out.push(["Categories", r.categories.join(", ")]);
  if (r.platforms?.length) out.push(["Store", andList(r.platforms.map((p) => PLATFORM_NAMES[p]))]);
  if (r.minVariantsPerProduct != null)
    out.push(["Catalogue", `${r.minVariantsPerProduct} or more variants per product`]);
  const values = (Object.entries(r.minOrderValue ?? {}) as [Country, number][]).map(
    ([c, v]) => `${CURRENCY[c]}${num(v)}`,
  );
  if (values.length) out.push(["Order value", `From ${andList(values)}`]);
  const m = r.monthlyOrders;
  if (m && (m.min != null || m.max != null)) {
    out.push([
      "Volume",
      m.min != null && m.max != null
        ? `${num(m.min)}–${num(m.max)} orders a month`
        : m.min != null
          ? `${num(m.min)} or more orders a month`
          : `Up to ${num(m.max!)} orders a month`,
    ]);
  }
  if (r.needsMarketplace) out.push(["Channels", "Also sells on at least one marketplace"]);
  if (r.requiredSignals?.length) out.push(["Look for", r.requiredSignals.join(", ")]);
  if (r.exclude?.length) out.push(["Leave out", r.exclude.join("; ")]);
  if (r.excludeDomains?.length) {
    out.push(["Never contact", `${r.excludeDomains.length} domain${r.excludeDomains.length === 1 ? "" : "s"}`]);
  }
  if (r.targetRoles?.length) out.push(["Contact", r.targetRoles.join(", then ")]);
  if (r.notes) out.push(["Notes", r.notes]);
  return out;
}
