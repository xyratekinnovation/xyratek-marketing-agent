import { MeetingsChart, WeeklyChart } from "@/components/charts";
import { OfferDot, PageHeader, Panel, Stat, cx } from "@/components/ui";
import { costs, inr, segmentPerformance, weekly } from "@/lib/mock-data";

export default function Analytics() {
  const spend = costs.reduce((a, c) => a + c.inr, 0);
  const meetings = weekly.reduce((a, w) => a + w.meetings, 0);
  const sent = weekly.reduce((a, w) => a + w.sent, 0);
  const replies = weekly.reduce((a, w) => a + w.replies, 0);
  const best = [...segmentPerformance].sort((a, b) => a.costPerMeetingInr - b.costPerMeetingInr)[0];
  return (
    <>
      <PageHeader
        guide="analytics"
        title="Analytics"
        description="Results since the first send on 9 November. Cost includes data, tools, mailboxes and AI usage."
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Emails sent" value={sent.toLocaleString("en-IN")} />
        <Stat
          label="Reply rate"
          value={`${((replies / sent) * 100).toFixed(1)}%`}
          sub="Industry cold-email norm is lower"
          tone="good"
        />
        <Stat label="Meetings booked" value={String(meetings)} />
        <Stat label="Spend this month" value={inr(spend)} sub={`${inr(Math.round(spend / meetings))} per meeting`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Panel title="Weekly activity">
          <WeeklyChart data={weekly} />
        </Panel>
        <Panel title="Meetings booked per week">
          <MeetingsChart data={weekly.slice(3)} />
        </Panel>
      </div>

      <Panel
        title="Segments, cheapest meeting first"
        className="mt-6"
        pad={false}
        action={<span className="text-[13px] text-muted">Best so far: {best.segment}</span>}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[14px]">
            <thead>
              <tr className="text-left text-[12.5px] text-muted">
                <th className="px-5 py-3 font-semibold">Segment</th>
                <th className="px-3 py-3 font-semibold">Offer</th>
                <th className="px-3 py-3 text-right font-semibold">Sent</th>
                <th className="px-3 py-3 text-right font-semibold">Reply rate</th>
                <th className="px-3 py-3 text-right font-semibold">Positive</th>
                <th className="px-3 py-3 text-right font-semibold">Meetings</th>
                <th className="px-5 py-3 text-right font-semibold">Cost per meeting</th>
              </tr>
            </thead>
            <tbody>
              {[...segmentPerformance]
                .sort((a, b) => a.costPerMeetingInr - b.costPerMeetingInr)
                .map((s, i) => (
                  <tr key={s.segment} className="border-t border-line">
                    <td className="px-5 py-3 font-semibold">{s.segment}</td>
                    <td className="px-3 py-3">
                      <OfferDot offer={s.offer} />
                    </td>
                    <td className="tabular px-3 py-3 text-right">{s.sent}</td>
                    <td className="tabular px-3 py-3 text-right">{s.replyRate.toFixed(1)}%</td>
                    <td className="tabular px-3 py-3 text-right">{s.positive}</td>
                    <td className="tabular px-3 py-3 text-right">{s.meetings}</td>
                    <td className={cx("tabular px-5 py-3 text-right font-semibold", i === 0 && "text-good")}>
                      {inr(s.costPerMeetingInr)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Where the money went this month">
          <ul className="space-y-3">
            {costs.map((c) => (
              <li key={c.item} className="grid grid-cols-[170px_1fr_80px] items-center gap-3 text-[13.5px]">
                <span className="text-muted">{c.item}</span>
                <div className="h-2.5 rounded-full bg-canvas">
                  <div
                    className="h-2.5 rounded-full bg-teal-600"
                    style={{ width: `${(c.inr / Math.max(...costs.map((x) => x.inr))) * 100}%` }}
                  />
                </div>
                <span className="tabular text-right font-semibold">{inr(c.inr)}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Performance agent suggestions">
          <ul className="space-y-3 text-[14px]">
            {[
              [
                "Shift 20% of UK jewellery volume to India furniture",
                "India furniture books meetings at about half the cost.",
              ],
              [
                "Shorter subject lines for the UK",
                "Subjects under 6 words got 1.8× the reply rate in the last 2 weeks.",
              ],
              [
                "Lead automation emails with COD, not marketplaces",
                "COD-first emails got 11 of 13 positive replies for that offer.",
              ],
            ].map(([t, why]) => (
              <li key={t} className="rounded-lg border border-line p-3">
                <div className="font-semibold">{t}</div>
                <div className="mt-0.5 text-[13px] text-muted">{why}</div>
                <div className="mt-2 flex gap-3 text-[13px] font-semibold">
                  <button className="text-teal-700 hover:underline">Apply</button>
                  <button className="text-muted hover:underline">Dismiss</button>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
