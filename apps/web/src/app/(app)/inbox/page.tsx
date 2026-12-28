"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarPlus, Clock, Ban, Send } from "lucide-react";
import { Badge, Button, CountryTag, PageHeader, Panel, cx } from "@/components/ui";
import { companyById, replies as seed } from "@/lib/mock-data";
import type { Reply } from "@/lib/types";

const INTENTS: (Reply["intent"] | "All")[] = ["All", "Interested", "Question", "Not now", "Wrong person", "Opt-out"];
const tone = (i: Reply["intent"]) =>
  (i === "Interested"
    ? "good"
    : i === "Opt-out"
      ? "bad"
      : i === "Question"
        ? "teal"
        : i === "Not now"
          ? "amber"
          : "neutral") as "good" | "bad" | "teal" | "amber" | "neutral";

function suggested(r: Reply) {
  const first = r.contactName.split(" ")[0];
  switch (r.intent) {
    case "Interested":
      return `Hi ${first},\n\nGreat to hear. I've put two slots below; pick whichever suits and I'll send an invite with the demo link.\n\n- Thursday 11 Dec, 3:00 pm\n- Friday 12 Dec, 11:00 am\n\nBest,\nPriya`;
    case "Question":
      return `Hi ${first},\n\nGood question. It works with your current theme: we add the viewer as a section on the product page, so nothing else changes. Happy to show it on one of your products in 15 minutes.\n\nBest,\nPriya`;
    case "Not now":
      return `Hi ${first},\n\nUnderstood, thanks for letting me know. I'll check back in early March.\n\nBest,\nPriya`;
    case "Wrong person":
      return `Hi ${first},\n\nThank you for passing this on, much appreciated.\n\nBest,\nPriya`;
    default:
      return "";
  }
}

export default function InboxPage() {
  const [items, setItems] = useState(seed);
  const [filter, setFilter] = useState<(typeof INTENTS)[number]>("All");
  const [openId, setOpenId] = useState(seed[0].id);
  const [notice, setNotice] = useState<string | null>(null);

  const list = items.filter((r) => filter === "All" || r.intent === filter);
  const open = items.find((r) => r.id === openId) ?? list[0];
  const co = open ? companyById(open.companyId) : null;
  const [draft, setDraft] = useState(open ? suggested(open) : "");

  const select = (r: Reply) => {
    setOpenId(r.id);
    setDraft(suggested(r));
    setItems((xs) => xs.map((x) => (x.id === r.id ? { ...x, read: true } : x)));
  };
  const act = (m: string) => {
    setNotice(m);
    setTimeout(() => setNotice(null), 2600);
  };

  return (
    <>
      <PageHeader
        guide="inbox"
        title="Inbox"
        description="Replies from every mailbox in one place. The Outreach agent sorts each one and drafts an answer; you send it."
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {INTENTS.map((i) => (
          <button
            key={i}
            onClick={() => setFilter(i)}
            className={cx(
              "h-9 rounded-lg px-3 text-[13.5px] font-semibold",
              filter === i ? "bg-teal-900 text-white" : "bg-panel text-muted ring-1 ring-line hover:text-ink",
            )}
          >
            {i}{" "}
            {i !== "All" && (
              <span className="tabular ml-1 opacity-70">{items.filter((r) => r.intent === i).length}</span>
            )}
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
        <Panel pad={false} className="h-fit">
          <ul>
            {list.map((r) => {
              const c = companyById(r.companyId);
              return (
                <li key={r.id}>
                  <button
                    onClick={() => select(r)}
                    className={cx(
                      "w-full border-b border-l-[3px] border-b-line px-4 py-3.5 text-left last:border-b-0",
                      open?.id === r.id ? "border-l-teal-600 bg-teal-50/60" : "border-l-transparent hover:bg-canvas",
                    )}
                  >
                    <div className="flex items-center gap-2">
                      {!r.read && <span className="h-2 w-2 rounded-full bg-teal-600" aria-label="Unread" />}
                      <span className={cx("flex-1 truncate text-[14px]", r.read ? "font-medium" : "font-bold")}>
                        {c.name}
                      </span>
                      <Badge tone={tone(r.intent)}>{r.intent}</Badge>
                    </div>
                    <div className="mt-1 line-clamp-2 text-[13px] text-muted">{r.snippet}</div>
                  </button>
                </li>
              );
            })}
            {list.length === 0 && (
              <li className="px-4 py-10 text-center text-[14px] text-muted">No replies with this label.</li>
            )}
          </ul>
        </Panel>

        {open && co && (
          <Panel pad={false}>
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-6 py-4">
              <div className="flex-1">
                <div className="text-[15px] font-semibold">
                  {open.contactName},{" "}
                  <Link href={`/leads/${co.id}`} className="hover:underline">
                    {co.name}
                  </Link>
                </div>
                <div className="text-[12.5px] text-muted">
                  {open.receivedAt.replace("T", " ").slice(0, 16)}; classified {open.intent.toLowerCase()} with{" "}
                  {open.confidence}% confidence
                </div>
              </div>
              <CountryTag country={co.country} withName />
            </div>
            <div className="px-6 py-5 text-[15px] leading-relaxed">{open.body}</div>

            {open.intent === "Opt-out" ? (
              <div className="border-t border-line bg-bad-50 px-6 py-4 text-[14px] text-bad">
                Added to the suppression list automatically. No further messages will go to this address from any
                campaign.
              </div>
            ) : (
              <div className="border-t border-line px-6 py-5">
                <div className="mb-2 text-[13px] font-semibold">Suggested reply</div>
                <textarea
                  aria-label="Reply"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={9}
                  className="w-full rounded-lg border border-line-strong p-3 text-[14.5px] leading-relaxed focus:border-teal-500 focus:outline-none"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="primary" onClick={() => act("Reply sent")}>
                    <Send size={15} /> Send reply
                  </Button>
                  <Button onClick={() => act("Meeting added to pipeline")}>
                    <CalendarPlus size={15} /> Book meeting
                  </Button>
                  <Button onClick={() => act("Snoozed until 2 March 2027")}>
                    <Clock size={15} /> Remind me later
                  </Button>
                  <Button variant="danger" onClick={() => act("Added to suppression list")}>
                    <Ban size={15} /> Do not contact
                  </Button>
                </div>
              </div>
            )}
          </Panel>
        )}
      </div>
      {notice && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-3 text-[14px] font-medium text-white shadow-lg"
        >
          {notice}
        </div>
      )}
    </>
  );
}
