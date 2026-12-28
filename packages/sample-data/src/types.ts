export type Offer = "configurator" | "site3d" | "automation";
export type Country = "IN" | "AE" | "GB";
export type Tier = "A" | "B" | "C";

export type LeadStatus =
  "discovered" | "researched" | "qualified" | "drafted" | "approved" | "in_sequence" | "replied" | "meeting" | "closed";

export interface Signal {
  label: string;
  detail: string;
  source: string; // URL the agent read
  seen: string; // ISO date
  supports: Offer[];
}

export interface Contact {
  id: string;
  name: string;
  title: string;
  email: string; // masked in the UI by default
  basis: "Legitimate interest" | "Consent" | "Blocked: consent required";
  verified: "valid" | "risky";
}

export interface Company {
  id: string;
  name: string;
  domain: string;
  country: Country;
  city: string;
  category: string;
  platform: "Shopify" | "WooCommerce" | "Magento" | "Custom";
  skuCount: number;
  variantsPerProduct: number;
  aov: number; // in local currency
  monthlyOrders: number;
  employees: string;
  marketplaces: string[];
  hasAR: boolean;
  cod: boolean;
  whatsapp: boolean;
  fit: Record<Offer, number>;
  tier: Tier;
  recommended: Offer;
  status: LeadStatus;
  signals: Signal[];
  contacts: Contact[];
  lastTouch: string | null;
  owner: string;
  addedOn: string;
}

export interface Draft {
  id: string;
  companyId: string;
  contactId: string;
  offer: Offer;
  campaignId: string;
  step: number;
  channel: "Email" | "LinkedIn";
  subject: string;
  body: string;
  reasoning: string[];
  citedSignals: number[]; // indices into company.signals
  model: string;
  costInr: number;
  createdAt: string;
}

export interface Campaign {
  id: string;
  name: string;
  offer: Offer;
  countries: Country[];
  categories: string[];
  status: "Draft" | "Active" | "Paused" | "Completed";
  leads: number;
  sent: number;
  replies: number;
  positive: number;
  meetings: number;
  bounces: number;
  complaints: number;
  steps: { day: number; channel: "Email" | "LinkedIn task" | "WhatsApp (opt-in)"; label: string }[];
  dailyCap: number;
  startedOn: string | null;
}

export interface Reply {
  id: string;
  companyId: string;
  contactName: string;
  campaignId: string;
  receivedAt: string;
  snippet: string;
  body: string;
  intent: "Interested" | "Not now" | "Wrong person" | "Opt-out" | "Question";
  confidence: number;
  read: boolean;
}

export interface Deal {
  id: string;
  companyId: string;
  offer: Offer;
  stage: "Meeting booked" | "Discovery done" | "Proposal sent" | "Negotiation" | "Won" | "Lost";
  valueInr: number;
  nextStep: string;
  due: string;
}

export interface AgentRun {
  id: string;
  agent: "Lead Generation" | "Research" | "Qualification" | "Strategist" | "Content" | "Outreach" | "Performance";
  target: string;
  status: "Succeeded" | "Running" | "Failed" | "Waiting for approval";
  startedAt: string;
  durationSec: number;
  model: string;
  tokens: number;
  costInr: number;
  note: string;
}

/** The ideal-customer rules a service starts with. Same shape as IcpRules in @xyratek/db. */
export interface SampleIcpRules {
  countries?: ("IN" | "AE" | "GB")[];
  categories?: string[];
  platforms?: ("shopify" | "woocommerce" | "magento" | "custom" | "unknown")[];
  minVariantsPerProduct?: number;
  minOrderValue?: { IN?: number; AE?: number; GB?: number };
  monthlyOrders?: { min?: number; max?: number };
  needsMarketplace?: boolean;
  requiredSignals?: string[];
  exclude?: string[];
  excludeDomains?: string[];
  targetRoles?: string[];
  notes?: string;
}
