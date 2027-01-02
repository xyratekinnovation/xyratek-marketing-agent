"use client";

import { AlertTriangle, ExternalLink, Mail } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Button, cx, Panel } from "@/components/ui";
import { type Campaign, type CampaignMessage, draftedByWords } from "@/lib/campaigns";

const STATUS: Record<
  CampaignMessage["status"],
  { words: string; tone: "amber" | "good" | "bad" | "neutral" | "teal" }
> = {
  drafted: { words: "Waiting for review", tone: "amber" },
  skipped: { words: "Not written", tone: "bad" },
  approved: { words: "Approved", tone: "good" },
  rejected: { words: "Rejected", tone: "neutral" },
  sent: { words: "Sent", tone: "teal" },
  bounced: { words: "Bounced", tone: "bad" },
};

/** The campaign's first emails: start the drafting agent, watch it fill up, read each draft and what it is based on. */
export function EmailDrafts({
  campaign: c,
  messages,
  drafting,
  canEdit,
  pending,
  onRequest,
}: {
  campaign: Campaign;
  messages: CampaignMessage[];
  drafting: boolean;
  canEdit: boolean;
  pending: boolean;
  onRequest: () => void;
}) {
  const [open, setOpen] = useState<string | null>(messages[0]?.id ?? null);
  const target = Math.min(c.dailyCap * 2, c.brands);

  return (
    <Panel
      className="mb-6"
      pad={false}
      title={
        <span className="inline-flex items-center gap-2">
          <Mail size={15} aria-hidden className="text-teal-700" /> Emails
        </span>
      }
      action={
        c.draftsRequested && (
          <Link href={`/review?campaign=${c.id}`} className="text-[13.5px] font-semibold text-teal-700 hover:underline">
            Review queue
          </Link>
        )
      }
    >
      {!c.draftsRequested ? (
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
          <p className="max-w-[640px] text-[14px] text-muted">
            The drafting agent writes the first email for the next {target} brands on the list (about two days at{" "}
            {c.dailyCap} a day), and keeps that many ready as emails go out. AI sees only each brand&apos;s public
            findings; names are filled in afterwards. Every email waits in the Review queue.
          </p>
          {canEdit && (
            <Button variant="primary" disabled={pending || c.brands === 0} onClick={onRequest}>
              Write first emails
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-1 border-b border-line px-6 py-3.5 text-[13.5px]">
            <span>
              First emails: <b className="tabular">{c.drafts.drafted}</b> waiting for review
            </span>
            {c.drafts.skipped > 0 && (
              <span className="text-bad">
                <b className="tabular">{c.drafts.skipped}</b> not written (no contact we may email)
              </span>
            )}
            <span className="text-muted">
              {c.drafts.approved} approved · {c.drafts.rejected} rejected · {c.drafts.sent} sent
            </span>
            {drafting && (
              <span role="status" className="text-teal-700">
                Writing… {c.drafts.drafted + c.drafts.skipped} of {target}
              </span>
            )}
          </div>
          {messages.length === 0 && (
            <p className="px-6 py-8 text-center text-[14px] text-muted">
              No emails yet. The drafting agent starts within two minutes; this page updates by itself.
            </p>
          )}
          <ul>
            {messages.map((m) => (
              <li key={m.id} className="border-b border-line last:border-b-0">
                <button
                  type="button"
                  aria-expanded={open === m.id}
                  onClick={() => setOpen(open === m.id ? null : m.id)}
                  className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-6 py-3.5 text-left hover:bg-canvas"
                >
                  <span className="min-w-[160px] font-semibold">{m.brand}</span>
                  <span className="min-w-0 flex-1 truncate text-[14px]">
                    {m.step > 0 && (
                      <span className="mr-2 text-[12.5px] text-muted">Email {m.step + 1} (follow-up)</span>
                    )}
                    {m.status === "skipped" ? m.warnings.at(-1) : m.subject}
                  </span>
                  {m.warnings.length > 0 && m.status !== "skipped" && (
                    <span className="inline-flex items-center gap-1 text-[12.5px] text-amber-700">
                      <AlertTriangle size={13} aria-hidden /> {m.warnings.length} to check
                    </span>
                  )}
                  <Badge tone={STATUS[m.status].tone}>
                    {m.status === "skipped" && m.step > 0 ? "Cancelled" : STATUS[m.status].words}
                  </Badge>
                </button>
                {open === m.id && m.status !== "skipped" && (
                  <div className="grid gap-5 px-6 pb-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
                    <div className="rounded-lg border border-line bg-canvas p-4">
                      <div className="text-[12.5px] text-muted">
                        To {m.contactName ?? "–"}
                        {m.contactTitle ? `, ${m.contactTitle}` : ""} · {m.contactEmail ?? "–"}
                      </div>
                      <div className="mt-1 text-[14.5px] font-semibold">{m.subject}</div>
                      <p className="mt-3 whitespace-pre-wrap text-[14px] leading-relaxed">{m.body}</p>
                    </div>
                    <div className="space-y-4 text-[13.5px]">
                      <div>
                        <div className="mb-1.5 font-semibold text-muted">Based on</div>
                        {m.citations.length ? (
                          <ul className="space-y-1.5">
                            {m.citations.map((x) => (
                              <li key={x.label}>
                                <a
                                  href={x.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  className="inline-flex items-start gap-1 text-teal-700 hover:underline"
                                >
                                  {x.label} <ExternalLink size={12} className="mt-1 shrink-0" aria-hidden />
                                </a>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-muted">No findings: the email is generic.</p>
                        )}
                      </div>
                      {m.warnings.length > 0 && (
                        <div>
                          <div className="mb-1.5 font-semibold text-muted">Check before approving</div>
                          <ul className="space-y-1">
                            {m.warnings.map((w) => (
                              <li key={w} className="flex gap-1.5 text-amber-700">
                                <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden /> {w}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <p className={cx("text-[12.5px] text-faint")}>{draftedByWords(m.model)}.</p>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
