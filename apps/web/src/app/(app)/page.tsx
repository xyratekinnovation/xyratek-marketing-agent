import Link from "next/link";
import { CheckCheck, Inbox, CalendarCheck } from "lucide-react";
import { Funnel, WeeklyChart } from "@/components/charts";
import { CountryTag, OfferDot, PageHeader, Panel, Stat, cx } from "@/components/ui";
import {
  campaigns,
  companies,
  costs,
  drafts,
  funnel,
  mailboxes,
  OFFERS,
  replies,
  weekly,
  deals,
  companyById,
  inrLakh,
} from "@/lib/mock-data";
import type { Country, Offer } from "@/lib/types";

export default function Dashboard() {
  const qualified = 512;
  const target = 1000;
  const sent30 = weekly.slice(-4).reduce((a, w) => a + w.sent, 0);
  const replies30 = weekly.slice(-4).reduce((a, w) => a + w.replies, 0);
  const meetings30 = weekly.slice(-4).reduce((a, w) => a + w.meetings, 0);
  const spend = costs.reduce((a, c) => a + c.inr, 0);
  const unread = replies.filter((r) => !r.read).length;
  const upcoming = deals.filter((d) => d.stage === "Meeting booked");

  const countries: Country[] = ["IN", "AE", "GB"];
  const offers: Offer[] = ["configurator", "site3d", "automation"];
  const grid = countries.map((c) => ({
    country: c,
    cells: offers.map((o) => companies.filter((x) => x.country === c && x.recommended === o && x.tier !== "C").length),
  }));

  return (
    <>
      <PageHeader
        title="Good evening, Priya"
        description="Thursday 10 December. Three things need you today; everything else is running."
      />

      {/* today's actions: the reason someone opens the app */}
      <div className="mb-6 grid gap-3 md:grid-cols-3">
        <Link
          href="/review"
          className="group flex items-center gap-4 rounded-[var(--radius-box)] border border-amber-100 bg-amber-50 px-5 py-4 hover:border-amber-600"
        >
          <CheckCheck className="text-amber-700" size={22} />
          <div>
            <div className="text-[15px] font-semibold text-ink">{drafts.length} drafts waiting for approval</div>
            <div className="text-[13px] text-amber-700">About {Math.ceil(drafts.length * 0.6)} minutes to clear</div>
          </div>
        </Link>
        <Link
          href="/inbox"
          className="flex items-center gap-4 rounded-[var(--radius-box)] border border-line bg-panel px-5 py-4 hover:border-teal-500"
        >
          <Inbox className="text-teal-600" size={22} />
          <div>
            <div className="text-[15px] font-semibold text-ink">{unread} new replies</div>
            <div className="text-[13px] text-muted">
              {replies.filter((r) => !r.read && r.intent === "Interested").length} marked interested
            </div>
          </div>
        </Link>
        <Link
          href="/pipeline"
          className="flex items-center gap-4 rounded-[var(--radius-box)] border border-line bg-panel px-5 py-4 hover:border-teal-500"
        >
          <CalendarCheck className="text-teal-600" size={22} />
          <div>
            <div className="text-[15px] font-semibold text-ink">{upcoming.length} meetings booked</div>
            <div className="text-[13px] text-muted">Next: {companyById(upcoming[0].companyId).name}</div>
          </div>
        </Link>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="Qualified leads"
          value={qualified.toLocaleString("en-IN")}
          sub={`${Math.round((qualified / target) * 100)}% of the 1,000 Phase 1 goal`}
        />
        <Stat
          label="Emails sent, last 4 weeks"
          value={sent30.toLocaleString("en-IN")}
          sub="Bounce rate 1.4%"
          tone="good"
        />
        <Stat
          label="Reply rate"
          value={`${((replies30 / sent30) * 100).toFixed(1)}%`}
          sub="Positive replies 2.9%"
          tone="good"
        />
        <Stat label="Meetings, last 4 weeks" value={String(meetings30)} sub="Target: 5–10 a month" />
        <Stat
          label="Cost per meeting"
          value={inrLakh(Math.round(spend / meetings30))}
          sub={`₹${spend.toLocaleString("en-IN")} spent this month`}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Panel title="Leads, sends and replies by week">
          <WeeklyChart data={weekly} />
        </Panel>
        <Panel title="Funnel, all campaigns">
          <Funnel data={funnel} />
        </Panel>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_1fr]">
        <Panel
          title="A and B-tier leads by country and offer"
          action={
            <Link href="/leads" className="text-[13px] font-semibold text-teal-700 hover:underline">
              Open leads
            </Link>
          }
          pad={false}
        >
          <table className="w-full text-[14px]">
            <thead>
              <tr className="text-left text-[12.5px] text-muted">
                <th className="px-5 py-3 font-semibold">Country</th>
                {offers.map((o) => (
                  <th key={o} className="px-3 py-3 font-semibold">
                    <OfferDot offer={o} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.map((row) => (
                <tr key={row.country} className="border-t border-line">
                  <td className="px-5 py-3">
                    <CountryTag country={row.country} withName />
                  </td>
                  {row.cells.map((n, i) => (
                    <td key={i} className="tabular px-3 py-3 font-semibold">
                      {/* sample counts scaled to look like a 1,000-lead database */}
                      {n * 21}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel
          title="Campaigns"
          action={
            <Link href="/campaigns" className="text-[13px] font-semibold text-teal-700 hover:underline">
              All campaigns
            </Link>
          }
          pad={false}
        >
          <ul>
            {campaigns.map((c) => (
              <li key={c.id} className="flex items-center gap-4 border-t border-line px-5 py-3.5 first:border-t-0">
                <span className="h-9 w-1.5 rounded-full" style={{ background: OFFERS[c.offer].color }} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-semibold">{c.name}</div>
                  <div className="text-[12.5px] text-muted">
                    {c.countries.map((x) => (x === "GB" ? "UK" : x === "AE" ? "UAE" : "India")).join(", ")};{" "}
                    {c.status === "Draft" ? "not started" : `${c.sent} sent`}
                  </div>
                </div>
                <div className="tabular text-right text-[13px]">
                  <div className="font-bold text-ink">{c.meetings} meetings</div>
                  <div className="text-muted">
                    {c.sent ? `${((c.replies / c.sent) * 100).toFixed(1)}% replies` : "—"}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title="Mailbox health" className="mt-6" pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[14px]">
            <thead>
              <tr className="text-left text-[12.5px] text-muted">
                <th className="px-5 py-3 font-semibold">Mailbox</th>
                <th className="px-3 py-3 font-semibold">Sent today</th>
                <th className="px-3 py-3 font-semibold">Warm-up</th>
                <th className="px-5 py-3 font-semibold">Spam complaints</th>
              </tr>
            </thead>
            <tbody>
              {mailboxes.map((m) => (
                <tr key={m.address} className="border-t border-line">
                  <td className="px-5 py-3 font-medium">{m.address}</td>
                  <td className="tabular px-3 py-3">
                    {m.sentToday} of {m.dailyCap}
                  </td>
                  <td className="px-3 py-3 text-muted">{m.warmup}</td>
                  <td className={cx("tabular px-5 py-3 font-semibold", m.health >= 0.1 ? "text-bad" : "text-good")}>
                    {m.health.toFixed(2)}% (limit 0.10%)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
