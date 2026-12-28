import { Plus } from "lucide-react";
import { Badge, ButtonLink, CountryTag, OfferDot, PageHeader, Panel } from "@/components/ui";
import { campaigns } from "@/lib/mock-data";
import { Term } from "@/components/help";

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");

export default function Campaigns() {
  return (
    <>
      <PageHeader
        guide="campaigns"
        title="Campaigns"
        description="One campaign per offer, audience and market. The system drafts every message; you approve first touches in the review queue."
        actions={
          <ButtonLink href="/campaigns/new" variant="primary">
            <Plus size={16} /> New campaign
          </ButtonLink>
        }
      />
      <div className="space-y-5">
        {campaigns.map((c) => (
          <Panel key={c.id} pad={false}>
            <div className="flex flex-wrap items-start gap-4 px-6 py-5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[17px] font-bold">{c.name}</h2>
                  <Badge tone={c.status === "Active" ? "good" : c.status === "Draft" ? "amber" : "neutral"}>
                    {c.status}
                  </Badge>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[13px] text-muted">
                  <OfferDot offer={c.offer} />
                  {c.countries.map((x) => (
                    <CountryTag key={x} country={x} withName />
                  ))}
                  <span>{c.categories.join(", ")}</span>
                </div>
              </div>
              <div className="text-right text-[13px] text-muted">
                {c.startedOn ? `Started ${c.startedOn}` : "Not started"}
                <div>Daily cap {c.dailyCap} emails</div>
              </div>
            </div>
            <div className="grid grid-cols-3 border-t border-line sm:grid-cols-6">
              {[
                ["Leads", String(c.leads)],
                ["Sent", String(c.sent)],
                ["Reply rate", pct(c.replies, c.sent)],
                ["Positive", String(c.positive)],
                ["Meetings", String(c.meetings)],
                ["Bounce rate", pct(c.bounces, c.sent)],
              ].map(([k, v]) => (
                <div key={k} className="border-r border-line px-6 py-3.5 last:border-r-0">
                  <div className="text-[12.5px] text-muted">
                    {k === "Bounce rate" ? <Term k="bounce">{k}</Term> : k}
                  </div>
                  <div className="tabular text-[18px] font-bold">{v}</div>
                </div>
              ))}
            </div>
            <ol className="flex flex-wrap gap-2 border-t border-line px-6 py-4">
              {c.steps.map((s, i) => (
                <li
                  key={i}
                  className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-[13px]"
                >
                  <span className="font-bold text-teal-700">Day {s.day}</span>
                  <span className="text-muted">{s.channel}:</span>
                  <span>{s.label}</span>
                </li>
              ))}
            </ol>
          </Panel>
        ))}
      </div>
    </>
  );
}
