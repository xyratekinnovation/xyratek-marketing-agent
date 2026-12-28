import {
  boolean,
  char,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { workspaces } from "./access.js";
import { createdAt, id, updatedAt, workspaceIsolation } from "./common.js";
import { country, emailStatus, lawfulBasis, offer, storePlatform } from "./enums.js";
import { citext } from "./types.js";

/** A business we might sell to. One row per website per workspace. */
export const companies = pgTable(
  "companies",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Normalised website domain, e.g. "brand.example": the deduplication key. */
    domain: citext("domain").notNull(),
    country: country("country").notNull(),
    city: text("city"),
    category: text("category"),
    platform: storePlatform("platform").notNull().default("unknown"),
    skuCount: integer("sku_count"),
    variantsPerProduct: integer("variants_per_product"),
    /** Typical order value in the local currency, with its ISO code. */
    typicalOrderValue: integer("typical_order_value"),
    currency: char("currency", { length: 3 }),
    monthlyOrdersEstimate: integer("monthly_orders_estimate"),
    employeesRange: text("employees_range"),
    marketplaces: text("marketplaces").array().notNull().default([]),
    hasArViewer: boolean("has_ar_viewer"),
    offersCod: boolean("offers_cod"),
    hasWhatsapp: boolean("has_whatsapp"),
    /** Where the record came from: "apollo", "csv:<file>", "crawler", "manual"… */
    source: text("source").notNull().default("manual"),
    /** When the store crawler last read the website, and how it went (see apps/workers/src/crawler). */
    crawledAt: timestamp("crawled_at", { withTimezone: true }),
    /** "ok", "blocked_by_robots", "unreachable", "error". */
    crawlStatus: text("crawl_status"),
    /** One plain sentence about the last crawl, e.g. why it failed. Never page text. */
    crawlNote: text("crawl_note"),
    /** Set by "Check website now"; the crawler picks it up within minutes and clears it. */
    crawlRequestedAt: timestamp("crawl_requested_at", { withTimezone: true }),
    /** The research agent's short summary of the brand, from its public pages (apps/workers/src/research). */
    researchSummary: text("research_summary"),
    researchedAt: timestamp("researched_at", { withTimezone: true }),
    /** "ok", "no_pages", "refused" (no AI configured or budget spent), "error". */
    researchStatus: text("research_status"),
    /** The model that wrote the summary, e.g. "gemini-3.1-flash-lite". */
    researchModel: text("research_model"),
    /** Voyage embedding of the research summary, for lookalike search. */
    embedding: vector("embedding", { dimensions: 1024 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("companies_workspace_domain").on(t.workspaceId, t.domain),
    index("companies_workspace_country").on(t.workspaceId, t.country),
    index("companies_crawl_due").on(t.workspaceId, t.crawledAt),
    workspaceIsolation(t.workspaceId),
  ],
).enableRLS();

/** A person at a company. Personal data: never sent to free-tier AI (see AGENTS.md). */
export const contacts = pgTable(
  "contacts",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    title: text("title"),
    email: citext("email"),
    emailStatus: emailStatus("email_status").notNull().default("unverified"),
    lawfulBasis: lawfulBasis("lawful_basis").notNull(),
    /** How we got this contact and why the basis applies, for audits and data requests. */
    basisNote: text("basis_note"),
    source: text("source").notNull().default("manual"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("contacts_workspace_email").on(t.workspaceId, t.email),
    index("contacts_company").on(t.companyId),
    workspaceIsolation(t.workspaceId),
  ],
).enableRLS();

/** A fact the Research agent found about a company, always with the page it came from. */
export const signals = pgTable(
  "signals",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    detail: text("detail").notNull().default(""),
    sourceUrl: text("source_url").notNull(),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull(),
    /** Which offers this signal supports. */
    supports: offer("supports").array().notNull().default([]),
    /** Who found it: "crawler", "research", "manual" or "sample". The crawler replaces only its own. */
    origin: text("origin").notNull().default("research"),
    createdAt: createdAt(),
  },
  (t) => [index("signals_company").on(t.companyId), workspaceIsolation(t.workspaceId)],
).enableRLS();
