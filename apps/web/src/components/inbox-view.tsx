"use client";

import { ChevronDown, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { can, useAccount } from "@/components/account";
import { Badge, Button, cx, EmptyState, PageHeader, Panel } from "@/components/ui";
import { gmailLink, type InboxItem, type InboxShow, KIND_WORDS, type ReplySort, SHOWS, SORTS } from "@/lib/inbox";

const SORT_TONE: Record<ReplySort, "good" | "amber" | "neutral" | "bad" | "teal"> = {
  interested: "good",
  later: "amber",
  not_interested: "neutral",
  wrong_person: "teal",
  opt_out: "bad",
};
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The Inbox: replies in the threads we started. People sort them; answering happens in Gmail. */
export function InboxView({
  show,
  items,
  toSort,
  notice,
  sort,
}: {
  show: InboxShow;
  items: InboxItem[];
  toSort: number;
  notice?: string;
  /** The server action; left out in the preview, where sorting only changes the screen. */
  sort?: (id: string, as: ReplySort) => Promise<{ error?: string }>;
}) {
  const router = useRouter();
  const account = useAccount();
  const canSort = !sort || can(account?.role, "review");
  const [local, setLocal] = useState<Record<string, ReplySort>>({});
  const [openId, setOpenId] = useState<string | null>(items[0]?.id ?? null);
  const [showOurs, setShowOurs] = useState(false);
  const [toast, setToast] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const open = items.find((i) => i.id === openId) ?? items[0];
  const sortedAs = (i: InboxItem) => local[i.id] ?? i.sortedAs;
  const flash = (tone: "ok" | "bad", text: string) => {
    setToast({ tone, text });
    setTimeout(() => setToast(null), 3000);
  };

  const doSort = (i: InboxItem, as: ReplySort) =>
    start(async () => {
      const words = SORTS.find((s) => s.value === as)!;
      if (sort) {
        const r = await sort(i.id, as);
        if (r.error) return flash("bad", r.error);
      }
      setLocal((l) => ({ ...l, [i.id]: as }));
      flash("ok", `Sorted as ${words.label.toLowerCase()}. ${words.effect}`);
      // Move on to the next one still to sort.
      const next = items.find((x) => x.id !== i.id && x.kind === "reply" && !sortedAs(x));
      if (next) setOpenId(next.id);
      if (sort) router.refresh();
    });

  return (
    <>
      <PageHeader
        guide="inbox"
        sample={!sort}
        title="Inbox"
        description="What came back in the threads we started. Bounces, out-of-office answers and opt-outs are handled automatically; sort the real replies and answer them in Gmail."
      />
      {notice && (
        <p role="status" className="mb-5 rounded-lg border border-line bg-canvas px-4 py-3 text-[13.5px] text-muted">
          {notice}
        </p>
      )}
      <nav aria-label="Show" className="mb-4 flex flex-wrap gap-2">
        {SHOWS.map((s) => (
          <Link
            key={s.value}
            href={s.value === "to_sort" ? "/inbox" : `/inbox?show=${s.value}`}
            aria-current={s.value === show ? "page" : undefined}
            className={cx(
              "flex h-9 items-center rounded-lg px-3 text-[13.5px] font-semibold",
              s.value === show ? "bg-teal-900 text-white" : "bg-panel text-muted ring-1 ring-line hover:text-ink",
            )}
          >
            {s.label}
            {s.value === "to_sort" && toSort > 0 && <span className="tabular ml-1.5 opacity-80">{toSort}</span>}
          </Link>
        ))}
      </nav>

      {items.length === 0 || !open ? (
        <EmptyState
          title={show === "to_sort" ? "Nothing to sort" : "Nothing here"}
          body={
            show === "to_sort"
              ? "New replies appear here within five minutes of arriving. Bounces, out-of-office answers and opt-outs are handled automatically."
              : "No replies with this label yet."
          }
        />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[360px_1fr]">
          <Panel pad={false} className="h-fit">
            <ul>
              {items.map((r) => {
                const s = sortedAs(r);
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenId(r.id);
                        setShowOurs(false);
                      }}
                      aria-current={open.id === r.id ? "true" : undefined}
                      className={cx(
                        "w-full border-b border-l-[3px] border-b-line px-4 py-3.5 text-left last:border-b-0",
                        open.id === r.id ? "border-l-teal-600 bg-teal-50/60" : "border-l-transparent hover:bg-canvas",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={cx(
                            "flex-1 truncate text-[14px]",
                            r.kind === "reply" && !s ? "font-bold" : "font-medium",
                          )}
                        >
                          {r.brand}
                        </span>
                        {s ? (
                          <Badge tone={SORT_TONE[s]}>{SORTS.find((x) => x.value === s)!.label}</Badge>
                        ) : r.kind !== "reply" ? (
                          <Badge tone={r.kind === "bounce" ? "bad" : "neutral"}>{KIND_WORDS[r.kind]}</Badge>
                        ) : (
                          <Badge tone="amber">To sort</Badge>
                        )}
                      </div>
                      <div className="mt-1 line-clamp-2 text-[13px] text-muted">
                        {r.bodyText || (r.kind === "bounce" ? "The email could not be delivered." : r.subject)}
                      </div>
                      <div className="mt-1 text-[12px] text-faint">{when(r.receivedAt)}</div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Panel>

          <Panel pad={false}>
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-6 py-4">
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold">
                  {open.contactName ?? open.fromEmail}
                  {open.contactTitle ? `, ${open.contactTitle}` : ""} at{" "}
                  <Link href={`/leads/${open.companyId}`} className="hover:underline">
                    {open.brand}
                  </Link>
                </div>
                <div className="text-[12.5px] text-muted">
                  {when(open.receivedAt)} · {open.fromEmail} · {open.campaignName}, reply to email {open.ourStep + 1}
                </div>
              </div>
              {sort && open.mailbox && (
                <a
                  href={gmailLink(open)}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-1 text-[13.5px] font-semibold text-teal-700 hover:underline"
                >
                  Answer in Gmail <ExternalLink size={13} aria-hidden />
                </a>
              )}
            </div>

            <div className="px-6 py-5">
              <div className="text-[13px] font-semibold text-muted">{open.subject}</div>
              {open.kind === "bounce" ? (
                <p className="mt-2 text-[14.5px] text-bad">
                  The email could not be delivered. The address is marked as not working and this brand&apos;s emails
                  stopped. Find another contact in Leads if the brand still fits.
                </p>
              ) : (
                <div className="mt-2 whitespace-pre-line text-[15px] leading-relaxed">
                  {open.bodyText || "(No text)"}
                </div>
              )}
              <button
                type="button"
                aria-expanded={showOurs}
                onClick={() => setShowOurs((x) => !x)}
                className="mt-4 inline-flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-ink"
              >
                <ChevronDown size={14} aria-hidden className={cx(showOurs && "rotate-180")} /> The email we sent
              </button>
              {showOurs && (
                <div className="mt-2 rounded-lg border border-line bg-canvas p-4 text-[14px]">
                  <div className="font-semibold">{open.ourSubject}</div>
                  <p className="mt-2 whitespace-pre-wrap leading-relaxed text-muted">{open.ourBody}</p>
                </div>
              )}
            </div>

            {open.kind === "reply" || open.kind === "opt_out" ? (
              <div className="border-t border-line px-6 py-4">
                <div className="mb-2 text-[13px] font-semibold">
                  {sortedAs(open) ? "Sorted. Change it if it is wrong:" : "How should this be sorted?"}
                </div>
                <div className="flex flex-wrap gap-2">
                  {SORTS.map((s) => (
                    <Button
                      key={s.value}
                      size="sm"
                      variant={sortedAs(open) === s.value ? "primary" : s.value === "opt_out" ? "danger" : undefined}
                      disabled={pending || !canSort}
                      title={s.effect}
                      onClick={() => doSort(open, s.value)}
                    >
                      {s.label}
                    </Button>
                  ))}
                </div>
                {open.kind === "opt_out" && (
                  <p className="mt-3 text-[13px] text-muted">
                    The rules read this as a request to stop: the address is already on the do-not-contact list. If it
                    is really a normal reply, sort it differently (the block stays; remove it in Settings if needed).
                  </p>
                )}
              </div>
            ) : (
              <p className="border-t border-line px-6 py-4 text-[13px] text-muted">
                An out-of-office answer: nothing to do. The brand&apos;s emails carry on as planned.
              </p>
            )}
          </Panel>
        </div>
      )}
      {toast && (
        <div
          role="status"
          className={cx(
            "fixed bottom-6 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-lg px-4 py-3 text-[14px] font-medium text-white shadow-lg",
            toast.tone === "ok" ? "bg-ink" : "bg-bad",
          )}
        >
          {toast.text}
        </div>
      )}
    </>
  );
}
