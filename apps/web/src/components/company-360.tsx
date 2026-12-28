import Link from "next/link";
import { ArrowLeft, ExternalLink, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  Badge,
  Button,
  CountryTag,
  FitMeter,
  OfferDot,
  PageHeader,
  Panel,
  StatusPill,
  TierBadge,
} from "@/components/ui";
import { COUNTRIES, OFFERS, companies, deals, drafts, formatMoney, inrLakh, replies } from "@/lib/mock-data";

export function Company360({ id }: { id: string }) {
  const c = companies.find((x) => x.id === id)!;

  const deal = deals.find((d) => d.companyId === c.id);
  const draft = drafts.find((d) => d.companyId === c.id);
  const reply = replies.find((r) => r.companyId === c.id);

  const timeline = [
    { date: c.addedOn, text: "Found by the Lead Generation agent from the licensed data provider" },
    { date: "2026-12-02", text: `Research agent read the storefront and logged ${c.signals.length} signals` },
    { date: "2026-12-03", text: `Qualified as tier ${c.tier}; recommended offer: ${OFFERS[c.recommended].label}` },
    ...(draft ? [{ date: "2026-12-10", text: "First email drafted; waiting in the review queue" }] : []),
    ...(c.lastTouch ? [{ date: c.lastTouch, text: "Email 1 sent from priya@xyratek-studio.example" }] : []),
    ...(reply ? [{ date: reply.receivedAt.slice(0, 10), text: `Reply classified as "${reply.intent}"` }] : []),
    ...(deal ? [{ date: deal.due, text: `Pipeline: ${deal.stage}, ${inrLakh(deal.valueInr)}` }] : []),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const facts: [string, string][] = [
    ["Store platform", c.platform],
    ["Products", `${c.skuCount}, about ${c.variantsPerProduct} variants each`],
    ["Typical order", formatMoney(c.aov, c.country)],
    ["Orders a month (est.)", c.monthlyOrders.toLocaleString("en-IN")],
    ["Team size", c.employees],
    ["Marketplaces", c.marketplaces.length ? c.marketplaces.join(", ") : "None found"],
    ["3D or AR viewer", c.hasAR ? "Yes, basic" : "No"],
    ["Cash on delivery", c.cod ? "Yes" : "No"],
    ["WhatsApp chat", c.whatsapp ? "Yes" : "No"],
  ];

  return (
    <>
      <Link
        href="/leads"
        className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink"
      >
        <ArrowLeft size={15} /> All leads
      </Link>
      <PageHeader
        guide="company"
        title={c.name}
        description={`${c.category} brand in ${c.city}, ${COUNTRIES[c.country].name}. ${c.domain}`}
        actions={
          <>
            <Button variant="danger">Do not contact</Button>
            <Button>Add to campaign</Button>
            <Link
              href="/review"
              className="inline-flex h-10 items-center rounded-lg bg-teal-600 px-4 text-[14px] font-semibold text-white hover:bg-teal-700"
            >
              {draft ? "Review draft" : "Draft outreach"}
            </Link>
          </>
        }
      />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <TierBadge tier={c.tier} />
        <StatusPill status={c.status} />
        <CountryTag country={c.country} withName />
        <Badge>Owner: {c.owner}</Badge>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <Panel title="Fit by offer">
            <FitMeter fit={c.fit} recommended={c.recommended} size="lg" />
            <div className="mt-5 rounded-lg border border-teal-100 bg-teal-50 px-4 py-3 text-[14px]">
              <div className="mb-0.5 font-semibold text-teal-900">
                Lead with <OfferDot offer={c.recommended} label={false} /> {OFFERS[c.recommended].label}
              </div>
              <div className="text-teal-900/80">{OFFERS[c.recommended].pitch}</div>
            </div>
          </Panel>

          <Panel title={`What the Research agent found (${c.signals.length})`} pad={false}>
            <ul>
              {c.signals.map((s) => (
                <li
                  key={s.label}
                  className="flex flex-wrap items-start gap-x-4 gap-y-1 border-t border-line px-5 py-3.5 first:border-t-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold">{s.label}</div>
                    <div className="text-[13.5px] text-muted">{s.detail}</div>
                    <span className="mt-0.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-teal-700">
                      {s.source.replace("https://", "")} <ExternalLink size={12} />
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {s.supports.map((o) => (
                      <OfferDot key={o} offer={o} />
                    ))}
                  </div>
                  <div className="w-full text-[12px] text-faint">Seen {s.seen}</div>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="Store profile">
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[12.5px] text-muted">{k}</dt>
                  <dd className="text-[14px] font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="People" pad={false}>
            <ul>
              {c.contacts.map((p) => {
                const blocked = p.basis.startsWith("Blocked");
                return (
                  <li key={p.id} className="border-t border-line px-5 py-3.5 first:border-t-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[14px] font-semibold">{p.name}</div>
                      <Badge tone={p.verified === "valid" ? "good" : "amber"}>
                        {p.verified === "valid" ? "Email verified" : "Email risky"}
                      </Badge>
                    </div>
                    <div className="text-[13px] text-muted">{p.title}</div>
                    <div className="mt-1.5 flex items-center gap-1.5 text-[12.5px]">
                      {blocked ? (
                        <ShieldAlert size={14} className="text-bad" />
                      ) : (
                        <ShieldCheck size={14} className="text-good" />
                      )}
                      <span className={blocked ? "text-bad" : "text-muted"}>{p.basis}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>

          {deal && (
            <Panel title="Opportunity">
              <div className="flex items-baseline justify-between">
                <span className="text-[14px] font-semibold">{deal.stage}</span>
                <span className="tabular text-[20px] font-bold">{inrLakh(deal.valueInr)}</span>
              </div>
              <div className="mt-1 text-[13px] text-muted">
                Next: {deal.nextStep}, by {deal.due}
              </div>
            </Panel>
          )}

          <Panel title="Timeline">
            <ol className="relative space-y-4 border-l border-line pl-5">
              {timeline.map((t, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-panel bg-teal-600" />
                  <div className="text-[12px] text-faint">{t.date}</div>
                  <div className="text-[13.5px]">{t.text}</div>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>
    </>
  );
}
