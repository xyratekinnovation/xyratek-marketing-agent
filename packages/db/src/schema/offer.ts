import { boolean, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./access.js";
import { createdAt, id, updatedAt, workspaceIsolation } from "./common.js";
import { offer } from "./enums.js";

/** What we sell. Agents read pitch and proof points from here, so editing a service changes the next drafts. */
export const services = pgTable(
  "services",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Set for the three launch offers; null for catalogue services not yet prospected. */
    offer: offer("offer"),
    pitch: text("pitch").notNull().default(""),
    proofPoints: jsonb("proof_points").$type<string[]>().notNull().default([]),
    startingPriceInr: integer("starting_price_inr"),
    isLeadOffer: boolean("is_lead_offer").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("services_workspace").on(t.workspaceId), workspaceIsolation(t.workspaceId)],
).enableRLS();

/**
 * Rules for an ideal customer profile. Kept as JSON so new rule types need no migration.
 * Checked by matchIcp() in src/targeting.ts; any rule left out does not filter.
 */
export type IcpRules = {
  countries?: ("IN" | "AE" | "GB")[];
  /** Matched case-insensitively against the company's category, either way round ("Jewellery" ~ "Fine jewellery"). */
  categories?: string[];
  platforms?: ("shopify" | "woocommerce" | "magento" | "custom" | "unknown")[];
  minVariantsPerProduct?: number;
  /** Minimum typical order value in each country's currency (INR, AED, GBP). */
  minOrderValue?: { IN?: number; AE?: number; GB?: number };
  monthlyOrders?: { min?: number; max?: number };
  /** True when the brand must also sell on at least one marketplace (Amazon, Flipkart, Noon…). */
  needsMarketplace?: boolean;
  /** Signals the research agent should look for, e.g. "COD offered". Guidance; not checked by matchIcp. */
  requiredSignals?: string[];
  /** Reasons to leave a brand out, in words, e.g. "Already runs a full configurator". Guidance for agents. */
  exclude?: string[];
  /** Domains never to select (existing clients, competitors). Checked by matchIcp. */
  excludeDomains?: string[];
  /** Who to contact, in order, e.g. "Founder", "Head of e-commerce". */
  targetRoles?: string[];
  notes?: string;
};

export const icps = pgTable(
  "icps",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    rules: jsonb("rules").$type<IcpRules>().notNull().default({}),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("icps_workspace").on(t.workspaceId), workspaceIsolation(t.workspaceId)],
).enableRLS();
