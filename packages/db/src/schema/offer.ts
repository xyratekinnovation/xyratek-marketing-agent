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

/** Rules for an ideal customer profile. Kept as JSON so new rule types need no migration. */
export type IcpRules = {
  countries?: string[];
  categories?: string[];
  platforms?: string[];
  minVariantsPerProduct?: number;
  minOrderValueInr?: number;
  monthlyOrders?: { min?: number; max?: number };
  requiredSignals?: string[];
  exclude?: string[];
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
