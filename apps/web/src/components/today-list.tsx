"use client";

import { ArrowRight, BookOpen } from "lucide-react";
import Link from "next/link";
import { ROLE_LABELS, type Role, useAccount } from "@/components/account";
import { Panel } from "@/components/ui";
import { agentRuns, campaigns, deals, drafts, replies } from "@/lib/mock-data";

interface Item {
  text: string;
  detail: string;
  href: string;
  /** Needs doing today rather than when convenient. */
  urgent?: boolean;
}

/** What each role should do today, most urgent first. Counts come from sample data until those pages go live. */
function itemsFor(role: Role): Item[] {
  const interested = replies.filter((r) => !r.read && r.intent === "Interested").length;
  const unread = replies.filter((r) => !r.read).length;
  const meetings = deals.filter((d) => d.stage === "Meeting booked").length;
  const failed = agentRuns.filter((r) => r.status === "Failed").length;
  const highBounce = campaigns.filter((c) => c.status === "Active" && c.sent > 0 && c.bounces / c.sent > 0.03).length;

  const review: Item = {
    text: `Check ${drafts.length} drafts in the Review queue`,
    detail: `About ${Math.ceil(drafts.length * 1.5)} minutes. Nothing is sent until you approve it.`,
    href: "/review",
    urgent: drafts.length > 0,
  };
  const inbox: Item = {
    text: `Answer ${interested} interested ${interested === 1 ? "reply" : "replies"}`,
    detail: `${unread} unread in the Inbox. Interested brands should hear back today.`,
    href: "/inbox",
    urgent: interested > 0,
  };
  const pipeline: Item = {
    text: `Prepare for ${meetings} booked ${meetings === 1 ? "meeting" : "meetings"}`,
    detail: "Read each brand's Company 360 page before the call, then update the Pipeline after it.",
    href: "/pipeline",
  };
  const bounce: Item = {
    text: `${highBounce} ${highBounce === 1 ? "campaign has" : "campaigns have"} bounces above 3%`,
    detail: "Pause it and tell the admin: high bounces harm every mailbox.",
    href: "/campaigns",
    urgent: true,
  };
  const agents: Item = {
    text: `${failed} failed agent ${failed === 1 ? "run" : "runs"}`,
    detail: "Open the Agent console to see the error.",
    href: "/agents",
    urgent: true,
  };

  const list: Record<Role, (Item | false)[]> = {
    reviewer: [review],
    growth_manager: [inbox, highBounce > 0 && bounce, review, pipeline],
    admin: [failed > 0 && agents, highBounce > 0 && bounce, inbox, review, pipeline],
    viewer: [
      {
        text: "See this week's results",
        detail: "Replies, meetings and cost by offer and country.",
        href: "/analytics",
      },
      { text: "See open opportunities", detail: "Brands interested in a project, by stage.", href: "/pipeline" },
    ],
  };
  return list[role].filter((x): x is Item => Boolean(x));
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** The Dashboard's first panel: the reason someone opens the app. */
export function TodayList() {
  const account = useAccount();
  const role: Role = account?.role ?? "growth_manager";
  const items = itemsFor(role);
  const first = account?.name.split(" ")[0];

  return (
    <Panel
      className="mb-6"
      title={
        <span suppressHydrationWarning>
          {greeting()}
          {first ? `, ${first}` : ""}: your work today
        </span>
      }
      action={<span className="text-[12.5px] text-muted">As {ROLE_LABELS[role]}</span>}
    >
      <ol className="divide-y divide-line">
        {items.map((it, i) => (
          <li key={it.href + it.text}>
            <Link href={it.href} className="group flex items-center gap-4 py-3 first:pt-0">
              <span
                className={
                  it.urgent
                    ? "flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-600 text-[13px] font-bold text-white"
                    : "flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-100 text-[13px] font-bold text-teal-900"
                }
              >
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-ink group-hover:text-teal-700">{it.text}</span>
                <span className="block text-[13px] text-muted">{it.detail}</span>
              </span>
              <ArrowRight size={16} className="shrink-0 text-faint group-hover:text-teal-700" aria-hidden />
            </Link>
          </li>
        ))}
      </ol>
      <p className="mt-4 flex items-start gap-1.5 border-t border-line pt-3 text-[13px] text-muted">
        <BookOpen size={14} className="mt-0.5 shrink-0" aria-hidden />
        <span>
          New here? Your full routine is in the{" "}
          <Link href="/help" className="font-semibold text-teal-700 hover:underline">
            Team handbook
          </Link>
          . Numbers above are sample data until those pages go live.
        </span>
      </p>
    </Panel>
  );
}
