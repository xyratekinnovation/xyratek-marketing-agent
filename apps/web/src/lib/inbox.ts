// Shapes the Inbox needs, from the API or from sample data. Pure: safe in client components and the preview.
import type { Schemas } from "@xyratek/api-client";
import { campaigns, companyById, replies } from "@/lib/mock-data";

export type InboxItem = Schemas["InboxItemDto"];
export type ReplySort = "interested" | "later" | "not_interested" | "wrong_person" | "opt_out";
export type InboxShow = "to_sort" | "interested" | "later" | "closed" | "automatic" | "all";

export const SHOWS: { value: InboxShow; label: string }[] = [
  { value: "to_sort", label: "To sort" },
  { value: "interested", label: "Interested" },
  { value: "later", label: "Later" },
  { value: "closed", label: "Not interested" },
  { value: "automatic", label: "Handled automatically" },
  { value: "all", label: "All" },
];

/** The sort buttons, with what each one does. */
export const SORTS: { value: ReplySort; label: string; effect: string }[] = [
  { value: "interested", label: "Interested", effect: "Answer today, from Gmail." },
  { value: "later", label: "Later", effect: "Not now: note when to come back." },
  { value: "not_interested", label: "Not interested", effect: "The lead is closed." },
  { value: "wrong_person", label: "Wrong person", effect: "Ask who to talk to, or fix the contact in Leads." },
  { value: "opt_out", label: "Opt out", effect: "The address goes on the do-not-contact list." },
];

export const KIND_WORDS: Record<InboxItem["kind"], string> = {
  reply: "Reply",
  auto_reply: "Out of office",
  bounce: "Bounced",
  opt_out: "Opted out",
};

export function parseShow(v: unknown): InboxShow {
  return SHOWS.some((s) => s.value === v) ? (v as InboxShow) : "to_sort";
}

/** A link that opens the conversation in Gmail, in the right mailbox. */
export const gmailLink = (i: InboxItem) =>
  `https://mail.google.com/mail/?authuser=${encodeURIComponent(i.mailbox ?? "")}#all/${encodeURIComponent(i.threadId)}`;

const SAMPLE_SORT: Record<string, ReplySort | null> = {
  Interested: null,
  Question: null,
  "Not now": "later",
  "Wrong person": "wrong_person",
  "Opt-out": "opt_out",
};

export function sampleInbox(): { data: InboxItem[]; toSort: number } {
  const data: InboxItem[] = replies.map((r) => {
    const c = companyById(r.companyId);
    const k = campaigns.find((x) => x.id === r.campaignId);
    return {
      id: r.id,
      kind: r.intent === "Opt-out" ? "opt_out" : "reply",
      sortedAs: SAMPLE_SORT[r.intent] ?? null,
      companyId: c.id,
      brand: c.name,
      campaignId: r.campaignId,
      campaignName: k?.name ?? "Sample campaign",
      contactName: r.contactName,
      contactTitle: null,
      fromEmail: `${r.contactName.split(" ")[0]!.toLowerCase()}@${c.domain}`,
      subject: `Re: ${k?.name ?? "our note"}`,
      bodyText: r.body,
      ourSubject: k?.name ?? "Our first email",
      ourBody: "(Sample data: the email we sent appears here.)",
      ourStep: 0,
      threadId: r.id,
      mailbox: null,
      receivedAt: r.receivedAt,
      sortedByName: null,
    };
  });
  return { data, toSort: data.filter((d) => d.kind === "reply" && !d.sortedAs).length };
}
