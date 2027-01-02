// The compliance gate: the last check before any email goes out. Shared by the API (to show what would
// happen) and the sender (PR 23, which runs it again right before each send). An email is sent only when the
// verdict is "pass". "wait" means not now (paused, outside sending hours, a limit reached, the campaign not
// started, the country not confirmed); "block" means not like this (fix it or reject it).
//
// These rules are what the gate enforces, not legal advice. Each country must be confirmed by an admin after
// the privacy review before anything is sent there.
import { sql } from "drizzle-orm";
import type { Transaction } from "./client.js";
import { OPT_OUT_LINE } from "./drafts.js";
import type { Country } from "./audience.js";

export type GateVerdict = "pass" | "wait" | "block";
export type GateReason = { code: string; kind: "wait" | "block"; words: string };
export type GateResult = { verdict: GateVerdict; reasons: GateReason[] };

/** What the gate applies per country, in words, for Settings > Country rules. */
export const COUNTRY_RULES: Record<
  Country,
  { name: string; law: string; timeZone: string; weekend: number[]; rules: string[]; review: string }
> = {
  IN: {
    name: "India",
    law: "Digital Personal Data Protection Act 2023 and Rules 2025 (phased in until about May 2027)",
    timeZone: "Asia/Kolkata",
    weekend: [0],
    rules: [
      "Only people with a recorded lawful basis; anyone needing consent is blocked.",
      "Every email names Xyratek and has a one-line way to stop further emails.",
      "Sent Monday to Saturday, 9:00 to 18:00 India time.",
    ],
    review:
      "Ask the privacy lawyer how the DPDP Rules apply to B2B cold email, and which obligations start before May 2027.",
  },
  AE: {
    name: "United Arab Emirates",
    law: "Federal Decree-Law 45 of 2021 (PDPL) and the Consumer Protection Law",
    timeZone: "Asia/Dubai",
    weekend: [0, 6],
    rules: [
      "Only people with a recorded lawful basis; anyone needing consent is blocked.",
      "Every email names Xyratek and has a one-line way to stop further emails.",
      "Sent Monday to Friday, 9:00 to 18:00 Dubai time.",
    ],
    review:
      "Some advisers read the PDPL as needing consent for marketing. Ask the lawyer whether emailing a company address is allowed without it, and about free zones such as DIFC and ADGM.",
  },
  GB: {
    name: "United Kingdom",
    law: "UK GDPR and the Privacy and Electronic Communications Regulations (PECR)",
    timeZone: "Europe/London",
    weekend: [0, 6],
    rules: [
      "Only limited companies and LLPs: sole traders and most partnerships need consent, so they are blocked.",
      "No personal addresses such as Gmail or Outlook.com, which may belong to sole traders.",
      "Every email names Xyratek and has a one-line way to stop further emails.",
      "Sent Monday to Friday, 9:00 to 17:00 UK time.",
    ],
    review: "Ask the lawyer to confirm the legitimate interests assessment for emailing company staff.",
  },
};

const END_HOUR: Record<Country, number> = { IN: 18, AE: 18, GB: 17 };
const START_HOUR = 9;
/** A brand emailed by any campaign in this many days is not emailed again by another. */
export const BRAND_COOL_OFF_DAYS = 90;
const PERSONAL_MAILBOXES =
  /@(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|gmx|zoho|rediffmail)\.[a-z.]+$/i;

export interface GateOptions {
  /** First emails the workspace may send in 24 hours (the mailbox's limit). */
  dailyLimit: number;
  now?: Date;
}

/** Local weekday (0 Sunday) and hour in a time zone. */
export function localTime(at: Date, timeZone: string): { weekday: number; hour: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(at);
  const day = parts.find((p) => p.type === "weekday")!.value;
  const hour = Number(parts.find((p) => p.type === "hour")!.value);
  return { weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(day), hour };
}

/** Whether now is within sending hours for a country. */
export function inSendingHours(country: Country, at: Date): boolean {
  const rule = COUNTRY_RULES[country];
  const { weekday, hour } = localTime(at, rule.timeZone);
  return !rule.weekend.includes(weekday) && hour >= START_HOUR && hour < END_HOUR[country];
}

type Row = {
  status: string;
  step: number;
  subject: string;
  body: string;
  sent_at: Date | null;
  cl_status: string;
  campaign_id: string;
  campaign_status: string;
  daily_cap: number;
  company_id: string;
  country: Country;
  domain: string;
  contact_id: string | null;
  email: string | null;
  email_status: string | null;
  lawful_basis: string | null;
  suppressed_email: boolean;
  suppressed_domain: boolean;
  paused: boolean;
  country_confirmed: boolean;
  campaign_sent_24h: number;
  workspace_sent_24h: number;
  brand_emailed_recently: boolean;
  /** When the brand's first email in this campaign went out; null if it has not. */
  first_sent_at: Date | string | null;
  /** The campaign's steps, to find this step's day and the emails before it. */
  steps: { day: number; channel: string }[];
  /** Emails before this step that are settled: sent, or rejected or skipped by a person. */
  settled_before: number;
};

/** The gate's verdict for one email, with every reason in words. Runs inside withWorkspace. */
export async function checkGate(tx: Transaction, messageId: string, opts: GateOptions): Promise<GateResult> {
  const now = opts.now ?? new Date();
  // Raw queries take the time as text: the driver does not accept a Date here.
  const nowIso = now.toISOString();
  const [r] = await tx.execute<Row>(sql`
    select m.status, m.step, m.subject, m.body, m.sent_at, cl.status as cl_status,
      k.id as campaign_id, k.status as campaign_status, k.daily_cap,
      c.id as company_id, c.country, c.domain,
      p.id as contact_id, p.email::text as email, p.email_status, p.lawful_basis,
      exists (select 1 from suppressions s where s.kind = 'email' and s.value = p.email) as suppressed_email,
      exists (select 1 from suppressions s where s.kind = 'domain' and s.value = c.domain) as suppressed_domain,
      (select w.sending_paused_at is not null from workspaces w where w.id = m.workspace_id) as paused,
      exists (select 1 from country_approvals a where a.country = c.country) as country_confirmed,
      (select count(*)::int from messages x
        where x.campaign_id = k.id and x.step = 0 and x.sent_at > ${nowIso}::timestamptz - interval '24 hours') as campaign_sent_24h,
      (select count(*)::int from messages x
        where x.step = 0 and x.sent_at > ${nowIso}::timestamptz - interval '24 hours') as workspace_sent_24h,
      exists (
        select 1 from messages x
        where x.company_id = c.id and x.campaign_id <> k.id and x.sent_at is not null
          and x.sent_at > ${nowIso}::timestamptz - make_interval(days => ${BRAND_COOL_OFF_DAYS})
      ) as brand_emailed_recently,
      (select f.sent_at from messages f where f.campaign_lead_id = m.campaign_lead_id and f.step = 0) as first_sent_at,
      k.steps,
      (select count(*)::int from messages x
        where x.campaign_lead_id = m.campaign_lead_id and x.step < m.step
          and (x.sent_at is not null or x.status in ('rejected', 'skipped'))) as settled_before
    from messages m
    join campaign_leads cl on cl.id = m.campaign_lead_id
    join campaigns k on k.id = m.campaign_id
    join companies c on c.id = m.company_id
    left join contacts p on p.id = m.contact_id
    where m.id = ${messageId}::uuid
  `);
  if (!r)
    return { verdict: "block", reasons: [{ code: "not_found", kind: "block", words: "The email does not exist." }] };
  return judge(r, opts.dailyLimit, now);
}

/** The rules themselves, on one loaded row. Exported for tests. */
export function judge(r: Row, dailyLimit: number, now: Date): GateResult {
  const reasons: GateReason[] = [];
  const block = (code: string, words: string) => reasons.push({ code, kind: "block", words });
  const wait = (code: string, words: string) => reasons.push({ code, kind: "wait", words });
  const rule = COUNTRY_RULES[r.country];

  // Is it this email's turn at all?
  if (r.sent_at) block("already_sent", "Already sent.");
  else if (r.status !== "approved") block("not_approved", "Not approved by a person in the review queue.");
  if (r.cl_status === "removed") block("brand_removed", "The brand was taken out of the campaign.");
  if (r.cl_status === "finished")
    block("sequence_stopped", "The brand replied, bounced or asked to stop: its emails have stopped.");

  // The person.
  if (!r.contact_id || !r.email) block("no_contact", "Nobody to send it to.");
  else {
    if (r.email_status === "invalid") block("email_invalid", "The email address does not work.");
    if (r.email_status === "risky") block("email_risky", "The email address may bounce (risky).");
    if (r.lawful_basis === "blocked_consent_required")
      block("consent_required", "This person needs to have given consent first (for example a UK sole trader).");
    if (r.suppressed_email) block("suppressed_email", "The person is on the do-not-contact list.");
    if (r.country === "GB" && PERSONAL_MAILBOXES.test(r.email))
      block(
        "uk_personal_mailbox",
        "A personal mailbox (such as Gmail) in the UK may be a sole trader's: consent needed.",
      );
  }
  if (r.suppressed_domain) block("suppressed_domain", "The brand is on the do-not-contact list.");
  if (r.brand_emailed_recently)
    block("brand_recently_emailed", `Another campaign emailed this brand in the last ${BRAND_COOL_OFF_DAYS} days.`);

  // The email itself.
  if (!r.body.includes(OPT_OUT_LINE)) block("no_opt_out", "The line that lets people stop further emails is missing.");
  if (!r.body.includes("Xyratek")) block("no_sender", "The email does not say it is from Xyratek.");
  if (/\{[^{}\s]*\}/.test(`${r.subject}\n${r.body}`)) block("placeholder_left", "A {placeholder} was not filled in.");
  if (r.step > 0) {
    if (!r.first_sent_at) block("first_not_sent", "A follow-up can only go after the first email has gone out.");
  }
  if (r.step === 0 && /^\s*(re|fwd?|aw)\s*:/i.test(r.subject))
    block("misleading_subject", "A first email must not pretend to be a reply (Re: or Fwd:).");

  // Not now.
  if (r.paused) wait("paused", "Sending is paused for the whole workspace.");
  if (!r.country_confirmed)
    wait(
      "country_not_confirmed",
      `An admin has not yet confirmed the rules for ${rule.name} (Settings > Country rules).`,
    );
  if (r.campaign_status === "paused") wait("campaign_paused", "The campaign is paused.");
  else if (r.campaign_status !== "active") wait("campaign_not_started", "The campaign has not been started.");
  if (r.step === 0 && r.campaign_sent_24h >= r.daily_cap)
    wait("campaign_daily_cap", `The campaign's limit of ${r.daily_cap} first emails a day is reached.`);
  if (r.step === 0 && r.workspace_sent_24h >= dailyLimit)
    wait("daily_limit", `The mailbox limit of ${dailyLimit} first emails a day is reached.`);
  if (!inSendingHours(r.country, now)) wait("outside_hours", `Outside sending hours in ${rule.name}.`);
  if (r.step > 0 && r.first_sent_at) {
    const emailsBefore = r.steps.slice(0, r.step).filter((x) => x.channel === "email").length;
    if (r.settled_before < emailsBefore)
      wait("earlier_not_sent", "An earlier email in the sequence has not gone out yet.");
    const due = new Date(new Date(r.first_sent_at).getTime() + (r.steps[r.step]?.day ?? 0) * 86_400_000);
    if (now < due) wait("not_due", `Not due yet: it goes out from ${due.toISOString().slice(0, 10)}.`);
  }

  const verdict: GateVerdict = reasons.some((x) => x.kind === "block") ? "block" : reasons.length ? "wait" : "pass";
  return { verdict, reasons };
}
