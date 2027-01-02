// Audit actions in plain words, for the timeline, the agent console and the audit log. Uses only the
// counts and statuses stored with each entry (never text: the log holds no prompts or personal details).

type Data = Record<string, unknown>;
const n = (v: unknown) => (typeof v === "number" ? v : 0);
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const CRAWL: Record<string, string> = {
  ok: "Website checked",
  blocked_by_robots: "Website left alone: it asks bots not to read it",
  unreachable: "Website could not be reached",
  error: "Website could not be read",
};
const RESEARCH: Record<string, string> = {
  ok: "Researched",
  no_pages: "Not researched: no readable pages",
  refused: "Research waiting: no AI key, or the month's AI budget is spent",
  error: "Research failed: the AI's answer could not be used",
};

export function describeAction(action: string, data: Data = {}): string {
  switch (action) {
    case "company.crawled":
      return `${CRAWL[String(data.status)] ?? "Website checked"}${data.status === "ok" ? `: ${plural(n(data.signals), "finding")}` : ""}`;
    case "company.researched":
      return `${RESEARCH[String(data.status)] ?? "Researched"}${data.status === "ok" ? `: ${plural(n(data.findings), "finding")} from ${plural(n(data.pages), "page")}` : ""}`;
    case "lead.scored":
      return `Scored: best fit ${String(data.offer ?? "")} ${n(data.score)}, tier ${String(data.tier ?? "")}`;
    case "company.crawl_requested":
      return "Website check asked for";
    case "company.do_not_contact":
      return "Marked do not contact";
    case "lead.assigned":
      return "Lead assigned to a teammate";
    case "lead.unassigned":
      return "Lead unassigned";
    case "leads.exported":
      return `Exported ${plural(n(data.rows), "lead")} to CSV`;
    case "leads.imported":
      return `Imported ${String(data.file ?? "a file")}: ${plural(n(data.newBrands), "new brand")}, ${plural(n(data.newContacts), "new contact")}, ${plural(n(data.skipped), "row")} skipped`;
    case "service.created":
      return "Added a service";
    case "service.updated":
      return "Changed a service";
    case "icp.created":
      return "Added an ideal customer profile";
    case "icp.updated":
      return "Changed an ideal customer profile";
    case "campaign.created":
      return `Created a draft campaign: ${plural(n(data.brands), "brand")} planned`;
    case "campaign.updated":
      return "Changed a draft campaign";
    case "campaign.audience_refreshed":
      return `Campaign audience refreshed: ${plural(n(data.brands), "brand")} (${n(data.added)} new, ${n(data.dropped)} dropped)`;
    case "campaign.plan_requested":
      return "Asked the strategist for a new plan";
    case "campaign.planned":
      return `Campaign planned: ${plural(n(data.brands), "brand")}${data.model === "rules" ? ", rules only" : `, ${plural(n(data.angles), "angle")} from AI`}`;
    case "campaign.brands_removed":
      return `Removed ${plural(n(data.brands), "brand")} from a campaign`;
    case "campaign.brands_restored":
      return `Put ${plural(n(data.brands), "brand")} back in a campaign`;
    case "campaign.drafts_requested":
      return "Asked the drafting agent to write first emails";
    case "message.drafted":
      if (data.status === "skipped") return "Email not written: no contact we may email";
      {
        const which = n(data.step) > 0 ? `Follow-up (email ${n(data.step) + 1})` : "First email";
        return String(data.model ?? "").startsWith("template")
          ? `${which} drafted from the template`
          : `${which} drafted by AI, based on ${plural(n(data.citations), "finding")}`;
      }
    case "message.approved":
      return data.edited ? "Approved an email after editing it" : "Approved an email";
    case "message.rejected":
      return `Rejected an email: ${REJECT_WORDS[String(data.reason)] ?? "other reason"}`;
    case "message.redraft_requested":
      return "Asked for a new draft of an email";
    case "message.reopened":
      return "Moved an email back to review";
    case "compliance.sending_paused":
      return "Paused all sending (kill switch)";
    case "compliance.sending_resumed":
      return "Resumed sending";
    case "compliance.country_confirmed":
      return `Confirmed the sending rules for ${COUNTRY_WORDS[String(data.country)] ?? data.country}`;
    case "compliance.country_withdrawn":
      return `Withdrew the sending rules for ${COUNTRY_WORDS[String(data.country)] ?? data.country}: sending there stops`;
    case "campaign.started":
      return "Started a campaign";
    case "campaign.resumed":
      return "Resumed a campaign";
    case "campaign.paused":
      return "Paused a campaign";
    case "mailbox.connected":
      return "Connected a sending mailbox";
    case "mailbox.removed":
      return "Disconnected a sending mailbox";
    case "mailbox.test_requested":
      return "Asked for a test email from a mailbox to itself";
    case "mailbox.test_sent":
      return "Test email sent from a mailbox to itself";
    case "mailbox.limit_changed":
      return `Changed a mailbox's daily limit to ${n(data.dailyLimit)}`;
    case "message.sent":
      return n(data.step) === 0 ? "First email sent" : `Follow-up sent (email ${n(data.step) + 1}), in the same thread`;
    case "message.send_failed":
      return `Email not sent: ${String(data.reason ?? "the mailbox refused it")}`;
    case "reply.received":
      return "Reply received: the brand's emails stopped";
    case "reply.opt_out":
      return "Asked not to be emailed: address blocked, emails stopped";
    case "message.bounced":
      return "Email bounced: address marked not working, emails stopped";
    case "reply.sorted":
      return `Sorted a reply as ${SORT_WORDS[String(data.as)] ?? data.as}`;
    case "campaign.deleted":
      return "Deleted a draft campaign";
    case "seed.completed":
      return "Loaded the sample data";
    default:
      return action.replace(/[._]/g, " ");
  }
}

/** True when the entry records something that went wrong and may need a person. */
const SORT_WORDS: Record<string, string> = {
  interested: "interested",
  later: "later",
  not_interested: "not interested",
  wrong_person: "wrong person",
  opt_out: "opt out",
};

const COUNTRY_WORDS: Record<string, string> = { IN: "India", AE: "the UAE", GB: "the UK" };

const REJECT_WORDS: Record<string, string> = {
  wrong_facts: "facts wrong or unsupported",
  wrong_person: "wrong person",
  tone: "tone is off",
  not_a_fit: "brand is not a fit",
  do_not_contact: "do not contact this brand",
  other: "other reason",
};

export function isProblem(action: string, data: Data = {}): boolean {
  return (
    (action === "company.crawled" && ["unreachable", "error"].includes(String(data.status))) ||
    (action === "company.researched" && ["refused", "error"].includes(String(data.status))) ||
    (action === "message.drafted" && data.status === "skipped") ||
    action === "message.send_failed"
  );
}

export const AGENT_ACTIONS: Record<string, string[]> = {
  crawler: ["company.crawled"],
  research: ["company.researched"],
  scoring: ["lead.scored"],
  strategist: ["campaign.planned"],
  drafting: ["message.drafted"],
  sending: ["message.sent", "message.send_failed", "mailbox.test_sent"],
  replies: ["reply.received", "reply.opt_out", "message.bounced"],
};
