// Turns an uploaded CSV into an import plan: which brands are new, which already exist, which rows are
// skipped and why, and the contacts with their lawful basis. Pure, so it is easy to test; the controller
// loads what already exists and writes the plan.
import type { CsvTable } from "./csv.js";

export const FIELDS = [
  "name",
  "website",
  "country",
  "city",
  "category",
  "platform",
  "contactName",
  "contactTitle",
  "contactEmail",
] as const;
export type Field = (typeof FIELDS)[number];
/** Column index in the file for each field, or null when the file has no such column. */
export type Mapping = Record<Field, number | null>;

export const FIELD_LABELS: Record<Field, string> = {
  name: "Brand name",
  website: "Website",
  country: "Country",
  city: "City",
  category: "Category",
  platform: "Store platform",
  contactName: "Contact name",
  contactTitle: "Contact job title",
  contactEmail: "Contact email",
};

const HEADER_WORDS: Record<Field, string[]> = {
  name: ["brand", "brand name", "company", "company name", "name", "organisation", "organization", "account name"],
  website: ["website", "domain", "url", "site", "web", "company website", "website url", "company domain"],
  country: ["country", "market", "company country", "country code"],
  city: ["city", "town", "location", "company city"],
  category: ["category", "industry", "vertical", "niche", "segment"],
  platform: ["platform", "store platform", "ecommerce platform", "technology", "store"],
  contactName: ["contact", "contact name", "full name", "person", "first and last name", "person name"],
  contactTitle: ["title", "job title", "designation", "role", "position", "contact title"],
  contactEmail: ["email", "email address", "contact email", "work email", "e-mail", "person email"],
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Guesses which column holds each field from the header names. Each column is used once. */
export function suggestMapping(headers: string[]): Mapping {
  const mapping = Object.fromEntries(FIELDS.map((f) => [f, null])) as Mapping;
  const used = new Set<number>();
  const normalised = headers.map(norm);
  // Exact header matches first, then headers that contain a word.
  for (const exact of [true, false]) {
    for (const f of FIELDS) {
      if (mapping[f] != null) continue;
      const i = normalised.findIndex(
        (h, idx) => !used.has(idx) && HEADER_WORDS[f].some((w) => (exact ? h === w : h.includes(w))),
      );
      if (i >= 0) {
        mapping[f] = i;
        used.add(i);
      }
    }
  }
  return mapping;
}

export type Country = "IN" | "AE" | "GB";
export type Platform = "shopify" | "woocommerce" | "magento" | "custom" | "unknown";
export type Basis = "legitimate_interest" | "consent" | "blocked_consent_required";

const COUNTRY_WORDS: Record<string, Country> = {
  in: "IN",
  ind: "IN",
  india: "IN",
  bharat: "IN",
  ae: "AE",
  uae: "AE",
  "united arab emirates": "AE",
  dubai: "AE",
  "abu dhabi": "AE",
  sharjah: "AE",
  emirates: "AE",
  gb: "GB",
  uk: "GB",
  "united kingdom": "GB",
  "great britain": "GB",
  britain: "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "northern ireland": "GB",
};

export function parseCountry(v: string): Country | null {
  return COUNTRY_WORDS[norm(v)] ?? null;
}

export function parsePlatform(v: string): Platform {
  const s = norm(v);
  if (s.includes("shopify")) return "shopify";
  if (s.includes("woo")) return "woocommerce";
  if (s.includes("magento") || s.includes("adobe commerce")) return "magento";
  return s ? "custom" : "unknown";
}

/** "https://www.Brand.example/shop" → "brand.example"; null when it is not a website. */
export function normaliseDomain(v: string): string | null {
  const d = v
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) && !d.endsWith(".") ? d : null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Free webmail: in the UK these are usually sole traders, who need consent before cold email. */
const WEBMAIL = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "yahoo.co.in",
  "hotmail.com",
  "hotmail.co.uk",
  "outlook.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "rediffmail.com",
  "gmx.com",
  "zoho.com",
  "yandex.com",
  "mail.com",
]);
const GENERIC =
  /^(info|hello|hi|contact|sales|support|help|admin|team|office|enquiries|enquiry|care|customercare|orders|shop|marketing|accounts)@/;

export interface ImportOptions {
  /** Used for rows with no country column or an empty cell. */
  defaultCountry: Country | null;
  /**
   * The person importing confirms the UK contacts work for limited companies (corporate subscribers), so
   * legitimate interest can apply to their work email. Without it, UK contacts are blocked until consent.
   */
  ukCorporate: boolean;
}

export interface Existing {
  /** Domains already in the workspace. */
  domains: Set<string>;
  /** Contact emails already in the workspace, lower case. */
  emails: Set<string>;
  suppressedDomains: Set<string>;
  suppressedEmails: Set<string>;
}

export interface PlannedContact {
  name: string;
  title: string | null;
  email: string | null;
  lawfulBasis: Basis;
  /** Plain-words warnings, e.g. a generic inbox. */
  warnings: string[];
}

export interface PlannedCompany {
  domain: string;
  name: string;
  country: Country;
  city: string | null;
  category: string | null;
  platform: Platform;
  /** Already in the workspace: blanks are filled, nothing is overwritten. */
  exists: boolean;
  contacts: PlannedContact[];
  /** First row in the file for this brand (1 = the first row after the headers). */
  row: number;
}

export type RowResult =
  | {
      row: number;
      status: "new" | "existing" | "merged";
      name: string;
      domain: string;
      country: Country;
      note?: string;
    }
  | { row: number; status: "skipped"; name: string; domain: string | null; reason: string };

export interface ImportPlan {
  companies: PlannedCompany[];
  rows: RowResult[];
  summary: {
    rows: number;
    newBrands: number;
    existingBrands: number;
    skipped: number;
    newContacts: number;
    blockedContacts: number;
  };
}

const ROW_LIMIT = 5000;
export { ROW_LIMIT };

export function planImport(table: CsvTable, mapping: Mapping, options: ImportOptions, existing: Existing): ImportPlan {
  const cell = (r: string[], f: Field) => (mapping[f] == null ? "" : (r[mapping[f]!] ?? "").trim());
  const byDomain = new Map<string, PlannedCompany>();
  const rows: RowResult[] = [];
  const seenEmails = new Set<string>();

  table.rows.forEach((r, i) => {
    const row = i + 1;
    const name = cell(r, "name");
    const rawSite = cell(r, "website");
    const domain = rawSite ? normaliseDomain(rawSite) : null;
    const skip = (reason: string) => rows.push({ row, status: "skipped", name: name || "(no name)", domain, reason });

    if (!rawSite) return skip("No website: the website is how brands are matched");
    if (!domain) return skip(`“${rawSite.slice(0, 60)}” is not a website`);
    if (WEBMAIL.has(domain)) return skip("The website is an email provider, not a brand");
    if (existing.suppressedDomains.has(domain)) return skip("On the do-not-contact list");
    const rawCountry = cell(r, "country");
    const country = rawCountry ? parseCountry(rawCountry) : options.defaultCountry;
    if (!country) {
      return skip(
        rawCountry
          ? `Country “${rawCountry.slice(0, 40)}” is not India, the UAE or the UK`
          : "No country, and no default country chosen",
      );
    }

    let company = byDomain.get(domain);
    const merged = Boolean(company);
    if (!company) {
      company = {
        domain,
        name: (name || domain).slice(0, 200),
        country,
        city: cell(r, "city").slice(0, 120) || null,
        category: cell(r, "category").slice(0, 120) || null,
        platform: parsePlatform(cell(r, "platform")),
        exists: existing.domains.has(domain),
        contacts: [],
        row,
      };
      byDomain.set(domain, company);
    }

    let note: string | undefined;
    const contactName = cell(r, "contactName");
    const email = cell(r, "contactEmail").toLowerCase();
    if (contactName || email) {
      const warnings: string[] = [];
      if (email && !EMAIL.test(email)) {
        note = `Contact skipped: “${email.slice(0, 60)}” is not an email address`;
      } else if (email && (existing.emails.has(email) || seenEmails.has(email))) {
        note = "Contact already in the system";
      } else if (email && existing.suppressedEmails.has(email)) {
        note = "Contact skipped: on the do-not-contact list";
      } else {
        const emailDomain = email.split("@")[1] ?? "";
        const webmail = WEBMAIL.has(emailDomain);
        if (email && GENERIC.test(email)) warnings.push("Generic inbox, not a person");
        if (webmail) warnings.push("Personal email address");
        if (email && !webmail && emailDomain !== domain && !emailDomain.endsWith(`.${domain}`)) {
          warnings.push("Email domain differs from the website");
        }
        const lawfulBasis: Basis =
          country === "GB" && (webmail || !options.ukCorporate) ? "blocked_consent_required" : "legitimate_interest";
        if (email) seenEmails.add(email);
        company.contacts.push({
          name: (contactName || email.split("@")[0] || "Unknown").slice(0, 200),
          title: cell(r, "contactTitle").slice(0, 200) || null,
          email: email || null,
          lawfulBasis,
          warnings,
        });
        if (lawfulBasis === "blocked_consent_required") note = "UK contact blocked until consent is recorded";
        else if (warnings.length) note = warnings.join("; ");
      }
    }
    rows.push({
      row,
      status: merged ? "merged" : company.exists ? "existing" : "new",
      name: company.name,
      domain,
      country,
      ...(note ? { note } : {}),
    });
  });

  const companies = [...byDomain.values()];
  const contacts = companies.flatMap((c) => c.contacts);
  return {
    companies,
    rows,
    summary: {
      rows: table.rows.length,
      newBrands: companies.filter((c) => !c.exists).length,
      existingBrands: companies.filter((c) => c.exists).length,
      skipped: rows.filter((r) => r.status === "skipped").length,
      newContacts: contacts.length,
      blockedContacts: contacts.filter((c) => c.lawfulBasis === "blocked_consent_required").length,
    },
  };
}
