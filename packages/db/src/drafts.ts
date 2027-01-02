// Email templates and filling them in. The AI writes templates with placeholders and never sees who an email
// is for; code fills in the person's details here (AGENTS.md rule 4). Shared by the drafting agent and the API,
// so an edit in the review queue (PR 21) is filled in the same way.
import { sql } from "drizzle-orm";
import type { Transaction } from "./client.js";

/** The only placeholders a template may use. */
export const PLACEHOLDERS = ["first_name", "brand", "sender_name"] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

/** Every {word} in a text that is not a known placeholder. */
export function unknownPlaceholders(text: string): string[] {
  const found = [...text.matchAll(/\{([^{}\s]*)\}/g)].map((m) => m[1]!);
  return [...new Set(found.filter((p) => !(PLACEHOLDERS as readonly string[]).includes(p)))];
}

/** Mailbox words that are not a person's name. */
const NOT_A_NAME =
  /^(info|hello|hi|team|sales|support|contact|admin|care|help|orders?|marketing|office|enquir(y|ies))$/i;

/** Titles before a name: "Dr. Priya Rao" is greeted as Priya. */
const HONORIFIC = /^(dr|mr|mrs|ms|mx|miss|prof|sir|shri|smt|sri|er|capt)\.?$/i;

/** The first name to greet someone by, or "there" ("Hi there,") when the name is missing or not a person's. */
export function firstNameOf(fullName: string | null | undefined): string {
  const parts = (fullName ?? "").trim().split(/\s+/);
  while (parts.length > 1 && HONORIFIC.test(parts[0]!)) parts.shift();
  const first = parts[0]?.replace(/[^\p{L}'-]/gu, "") ?? "";
  if (first.length < 2 || NOT_A_NAME.test(first)) return "there";
  return first[0]!.toUpperCase() + first.slice(1);
}

export interface FillValues {
  firstName: string;
  brand: string;
  senderName: string;
}

export function fillTemplate(template: string, v: FillValues): string {
  return template
    .replaceAll("{first_name}", v.firstName)
    .replaceAll("{brand}", v.brand)
    .replaceAll("{sender_name}", v.senderName);
}

/**
 * Added by code under every first email, never written by AI: the sign-off and how to stop further emails.
 * The compliance gate (PR 22) checks it is there before anything is sent.
 */
export const OPT_OUT_LINE = "Not relevant? Reply “no” and I won't write again.";
export const EMAIL_FOOTER = `\n\n{sender_name}\nXyratek Innovation, Coimbatore\n\n${OPT_OUT_LINE}`;

/** Sender name for {sender_name} when the campaign's creator has no name on record. */
export const DEFAULT_SENDER = "The Xyratek team";

export type ChosenContact = {
  id: string;
  name: string;
  title: string | null;
  email: string;
};

/**
 * The best person to write to at a brand: someone we may email (a usable, unsuppressed email and a lawful
 * basis), founders and owners first, then heads of marketing or e-commerce, then managers; verified emails
 * before unverified. Null when there is nobody. Runs inside withWorkspace.
 */
export async function pickContact(tx: Transaction, companyId: string): Promise<ChosenContact | null> {
  const rows = await tx.execute<ChosenContact>(sql`
    select p.id, p.name, p.title, p.email::text as email
    from contacts p
    where p.company_id = ${companyId} and p.email is not null and p.email_status <> 'invalid'
      and p.lawful_basis <> 'blocked_consent_required'
      and not exists (select 1 from suppressions s where s.kind = 'email' and s.value = p.email)
      and not exists (
        select 1 from suppressions s join companies c on c.id = p.company_id
        where s.kind = 'domain' and s.value = c.domain
      )
    order by
      case
        when p.title ~* '(founder|owner|ceo|chief executive|proprietor|partner)' then 1
        when p.title ~* '(director|head|vp|vice president|marketing|growth|e-?commerce|digital|brand)' then 2
        when p.title ~* 'manager' then 3
        else 4
      end,
      case p.email_status when 'valid' then 0 when 'unverified' then 1 else 2 end,
      p.created_at
    limit 1
  `);
  return rows[0] ?? null;
}
