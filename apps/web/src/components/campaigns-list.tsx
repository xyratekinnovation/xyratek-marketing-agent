import { Plus } from "lucide-react";
import Link from "next/link";
import { Term } from "@/components/help";
import { Badge, ButtonLink, CountryTag, EmptyState, OfferDot, PageHeader, Panel } from "@/components/ui";
import { CHANNEL_WORDS, type CampaignsData, sendingDays, STATUS_WORDS } from "@/lib/campaigns";

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");

/** The Campaigns page: every campaign with its audience and sequence. Sending numbers arrive with PR 23. */
export function CampaignsList({ data }: { data: CampaignsData }) {
  return (
    <>
      <PageHeader
        guide="campaigns"
        sample={data.sample}
        title="Campaigns"
        description="One campaign is one offer, sent to a chosen group of brands, with a set sequence. New campaigns start as drafts: nothing is sent from here."
        actions={
          <ButtonLink href="/campaigns/new" variant="primary">
            <Plus size={16} aria-hidden /> New campaign
          </ButtonLink>
        }
      />
      {data.notice && (
        <p role="status" className="mb-5 rounded-lg border border-line bg-canvas px-4 py-3 text-[13.5px] text-muted">
          {data.notice}
        </p>
      )}
      {data.campaigns.length === 0 && (
        <EmptyState
          title="No campaigns yet"
          body="Create one with New campaign: pick an offer and who to reach, and the strategist suggests a plan."
          action={
            <ButtonLink href="/campaigns/new" variant="primary">
              New campaign
            </ButtonLink>
          }
        />
      )}
      <div className="space-y-5">
        {data.campaigns.map((c) => (
          <Panel key={c.id} pad={false}>
            <div className="flex flex-wrap items-start gap-4 px-6 py-5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[17px] font-bold">
                    {data.sample ? (
                      c.name
                    ) : (
                      <Link href={`/campaigns/${c.id}`} className="hover:text-teal-700 hover:underline">
                        {c.name}
                      </Link>
                    )}
                  </h2>
                  <Badge tone={c.status === "active" ? "good" : c.status === "draft" ? "amber" : "neutral"}>
                    {STATUS_WORDS[c.status]}
                  </Badge>
                  {c.planPending && <Badge tone="teal">Strategist working</Badge>}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[13px] text-muted">
                  <OfferDot offer={c.offer} />
                  {c.countries.map((x) => (
                    <CountryTag key={x} country={x} withName />
                  ))}
                  <span>Tiers {c.tiers.join(", ")}</span>
                  <span>{c.categories.length ? c.categories.join(", ") : "All categories"}</span>
                </div>
              </div>
              <div className="text-right text-[13px] text-muted">
                {c.brands} brands · up to {c.dailyCap} first emails a day
                <div>
                  {c.status === "draft"
                    ? `About ${sendingDays(c.brands, c.dailyCap)} sending days once started`
                    : c.createdByName
                      ? `Created by ${c.createdByName}`
                      : ""}
                </div>
              </div>
            </div>
            {c.stats && (
              <div className="grid grid-cols-3 border-t border-line sm:grid-cols-5">
                {[
                  ["Sent", String(c.stats.sent)],
                  ["Reply rate", pct(c.stats.replies, c.stats.sent)],
                  ["Positive", String(c.stats.positive)],
                  ["Meetings", String(c.stats.meetings)],
                  ["Bounce rate", pct(c.stats.bounces, c.stats.sent)],
                ].map(([k, v]) => (
                  <div key={k} className="border-r border-line px-6 py-3.5 last:border-r-0">
                    <div className="text-[12.5px] text-muted">
                      {k === "Bounce rate" ? <Term k="bounce">{k}</Term> : k}
                    </div>
                    <div className="tabular text-[18px] font-bold">{v}</div>
                  </div>
                ))}
              </div>
            )}
            <ol className="flex flex-wrap gap-2 border-t border-line px-6 py-4">
              {c.steps.map((s, i) => (
                <li
                  key={i}
                  className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-[13px]"
                >
                  <span className="font-bold text-teal-700">Day {s.day}</span>
                  <span className="text-muted">{CHANNEL_WORDS[s.channel]}:</span>
                  <span>{s.goal}</span>
                </li>
              ))}
            </ol>
          </Panel>
        ))}
      </div>
    </>
  );
}
