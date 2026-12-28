"use client";

import { MODEL_INFO } from "@xyratek/ai/catalog";
import { ArrowLeft, Ban, ExternalLink, RefreshCw, ShieldAlert, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { can, useAccount } from "@/components/account";
import { Term } from "@/components/help";
import {
  Badge,
  Button,
  CountryTag,
  cx,
  FitMeter,
  OfferDot,
  PageHeader,
  Panel,
  StatusPill,
  TierBadge,
} from "@/components/ui";
import type { CompanyView } from "@/lib/leads";
import { inrLakh, OFFERS } from "@/lib/mock-data";
import type { Offer } from "@/lib/types";

type Action = "assign_to_me" | "do_not_contact";

export interface CompanyEditor {
  act: (leadIds: string[], action: Action) => Promise<{ error?: string }>;
  checkWebsite: (companyId: string) => Promise<{ error?: string }>;
}

const CHECK_STATUS: Record<string, string> = {
  ok: "Read",
  blocked_by_robots: "Left alone: the site asks bots not to read it",
  unreachable: "Could not be reached",
  error: "Could not be read",
};

const VERIFIED: Record<
  CompanyView["contacts"][number]["verified"],
  { text: string; tone: "good" | "amber" | "bad" | "neutral" }
> = {
  valid: { text: "Email verified", tone: "good" },
  risky: { text: "Email risky", tone: "amber" },
  invalid: { text: "Email invalid", tone: "bad" },
  unverified: { text: "Not verified yet", tone: "neutral" },
};

/** Company 360: everything known about one brand. */
export function Company360({ company: c, editor }: { company: CompanyView; editor?: CompanyEditor }) {
  const router = useRouter();
  const account = useAccount();
  const canEdit = Boolean(editor && !c.sample && c.leadIds.length && can(account?.role, "edit_targeting"));
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string }>();
  const scored = c.recommended && c.fit[c.recommended] != null;

  function checkWebsite() {
    if (!editor) return;
    start(async () => {
      const r = await editor.checkWebsite(c.id);
      setMessage(
        r.error
          ? { tone: "bad", text: r.error }
          : { tone: "ok", text: "Website check asked for. The crawler reads it within about 5 minutes." },
      );
      if (!r.error) router.refresh();
    });
  }

  function run(action: Action) {
    if (!editor) return;
    setConfirming(false);
    start(async () => {
      const r = await editor.act(c.leadIds, action);
      setMessage(
        r.error
          ? { tone: "bad", text: r.error }
          : {
              tone: "ok",
              text:
                action === "assign_to_me" ? "Assigned to you." : "Marked do not contact. Nobody will email this brand.",
            },
      );
      if (!r.error) router.refresh();
    });
  }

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
        sample={c.sample}
        title={c.name}
        description={c.description}
        actions={
          canEdit && (
            <>
              {!c.doNotContact &&
                (confirming ? (
                  <>
                    <span className="text-[13.5px] text-muted">Never email this brand again?</span>
                    <Button variant="danger" onClick={() => run("do_not_contact")} disabled={pending}>
                      Yes, do not contact
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirming(false)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button variant="danger" onClick={() => setConfirming(true)} disabled={pending}>
                    <Ban size={16} /> Do not contact
                  </Button>
                ))}
              <Button onClick={() => run("assign_to_me")} disabled={pending}>
                <UserCheck size={16} /> Assign to me
              </Button>
            </>
          )
        }
      />
      {message && (
        <div
          role="status"
          className={cx(
            "mb-4 rounded-lg border px-4 py-2.5 text-[14px] font-medium",
            message.tone === "ok" ? "border-teal-100 bg-teal-50 text-teal-700" : "border-bad/30 bg-bad-50 text-bad",
          )}
        >
          {message.text}
        </div>
      )}
      {c.doNotContact && (
        <p className="mb-4 flex items-center gap-2 rounded-lg border border-bad/30 bg-bad-50 px-4 py-2.5 text-[14px] text-bad">
          <Ban size={16} aria-hidden /> This brand is on the do-not-contact list. Nothing will be sent to anyone here.
        </p>
      )}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        {c.tier && <TierBadge tier={c.tier} />}
        {c.status && <StatusPill status={c.status} />}
        <CountryTag country={c.country} withName />
        <Badge>Owner: {c.owner ?? "Unassigned"}</Badge>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          {c.research && <ResearchPanel research={c.research} />}

          <Panel title={<Term k="fitScore">Fit by offer</Term>}>
            {scored ? (
              <>
                <FitMeter fit={c.fit} recommended={c.recommended} size="lg" />
                {c.tier === "C" && !c.sample ? (
                  <div className="mt-5 rounded-lg border border-line bg-canvas px-4 py-3 text-[14px] text-muted">
                    Not a strong fit for any offer yet. Tier C brands are not contacted; read why below.
                  </div>
                ) : (
                  c.pitch &&
                  c.recommended && (
                    <div className="mt-5 rounded-lg border border-teal-100 bg-teal-50 px-4 py-3 text-[14px]">
                      <div className="mb-0.5 font-semibold text-teal-900">
                        Lead with <OfferDot offer={c.recommended} label={false} /> {c.pitch.title}
                      </div>
                      <div className="text-teal-900/80">{c.pitch.text}</div>
                    </div>
                  )
                )}
                <ScoreReasons reasons={c.reasons} recommended={c.recommended} />
                {c.scoredBy && c.scoredBy !== "sample" && (
                  <p className="mt-3 text-[12.5px] text-muted">{scoredByWords(c.scoredBy)}</p>
                )}
              </>
            ) : (
              <p className="text-[14px] text-muted">
                Not scored yet. Scores appear within about 10 minutes of the website check (after research, when AI is
                on).
              </p>
            )}
          </Panel>

          <Panel title={`What we found (${c.signals.length})`} pad={false}>
            {c.signals.length === 0 ? (
              <p className="px-5 py-4 text-[14px] text-muted">
                No signals yet. Each signal will have a date and a source link.
              </p>
            ) : (
              <ul>
                {c.signals.map((s) => (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-start gap-x-4 gap-y-1 border-t border-line px-5 py-3.5 first:border-t-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold">{s.label}</div>
                      <div className="text-[13.5px] text-muted">{s.detail}</div>
                      <a
                        href={s.source}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="mt-0.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-teal-700 hover:underline"
                      >
                        {s.source.replace(/^https?:\/\//, "")} <ExternalLink size={12} aria-hidden />
                      </a>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      {s.supports.map((o) => (
                        <OfferDot key={o} offer={o} />
                      ))}
                    </div>
                    <div className="w-full text-[12px] text-faint">
                      {ORIGIN[s.origin] ?? "Found"} {s.seen}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Store profile"
            action={
              canEdit &&
              c.websiteCheck &&
              (c.websiteCheck.requested ? (
                <span className="text-[13px] text-muted">Check asked for; within about 5 minutes</span>
              ) : (
                <Button size="sm" onClick={checkWebsite} disabled={pending}>
                  <RefreshCw size={14} /> Check website now
                </Button>
              ))
            }
          >
            {c.websiteCheck && (
              <p className="-mt-1 mb-4 text-[13px] text-muted">
                {c.websiteCheck.checkedAt ? (
                  <>
                    Website last checked {c.websiteCheck.checkedAt.slice(0, 10)}:{" "}
                    {CHECK_STATUS[c.websiteCheck.status ?? ""] ?? c.websiteCheck.status}. {c.websiteCheck.note}
                  </>
                ) : (
                  "The website has not been checked yet. New brands are checked within a few minutes of being added."
                )}
              </p>
            )}
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
              {c.facts.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[12.5px] text-muted">{k}</dt>
                  <dd className={cx("text-[14px] font-semibold", v === "Not known yet" && "font-normal text-faint")}>
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="People" pad={false}>
            {c.contacts.length === 0 ? (
              <p className="px-5 py-4 text-[14px] text-muted">No contacts yet.</p>
            ) : (
              <ul>
                {c.contacts.map((p) => {
                  const v = VERIFIED[p.verified];
                  return (
                    <li key={p.id} className="border-t border-line px-5 py-3.5 first:border-t-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[14px] font-semibold">{p.name}</div>
                        <Badge tone={v.tone}>{v.text}</Badge>
                      </div>
                      <div className="text-[13px] text-muted">{p.title ?? "Job title not known"}</div>
                      {p.email && <div className="text-[13px] text-muted">{p.email}</div>}
                      <div className="mt-1.5 flex items-center gap-1.5 text-[12.5px]">
                        {p.blocked ? (
                          <ShieldAlert size={14} className="text-bad" />
                        ) : (
                          <ShieldCheck size={14} className="text-good" />
                        )}
                        <span className={p.blocked ? "text-bad" : "text-muted"}>
                          <Term k="lawfulBasis">{p.basis}</Term>
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          {c.deal && (
            <Panel title="Opportunity">
              <div className="flex items-baseline justify-between">
                <span className="text-[14px] font-semibold">{c.deal.stage}</span>
                <span className="tabular text-[20px] font-bold">{inrLakh(c.deal.valueInr)}</span>
              </div>
              <div className="mt-1 text-[13px] text-muted">
                Next: {c.deal.nextStep}, by {c.deal.due}
              </div>
            </Panel>
          )}

          <Panel title="Timeline">
            <ol className="relative space-y-4 border-l border-line pl-5">
              {c.timeline.map((t, i) => (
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

/** "rules-v1+gemini-3.1-flash-lite" → words for people. */
function scoredByWords(version: string) {
  const model = version.split("+")[1];
  if (!model) return "Scored from the ideal customer rules and the website's findings (no AI).";
  return `Scored by ${MODEL_INFO[model]?.name ?? model} within the ideal customer rules: a brand that breaks a rule cannot score high.`;
}

const ORIGIN: Record<string, string> = {
  crawler: "From the website check,",
  research: "From AI research of the website,",
  manual: "Added by a teammate,",
  sample: "Sample data, seen",
};

const RESEARCH_STATUS: Record<string, string> = {
  no_pages: "The website could not be read, so there was nothing to research.",
  refused: "Research is waiting: no AI key is set up, or this month's AI budget is spent.",
  error: "The AI's answer could not be used. The brand will be researched again after its next website check.",
};

function ResearchPanel({ research: r }: { research: NonNullable<CompanyView["research"]> }) {
  const model = r.model ? (MODEL_INFO[r.model]?.name ?? r.model) : null;
  return (
    <Panel title="Research summary">
      {r.summary ? (
        <>
          <p className="text-[14.5px] leading-relaxed">{r.summary}</p>
          <p className="mt-3 flex items-start gap-1.5 text-[12.5px] text-muted">
            <Sparkles size={13} className="mt-0.5 shrink-0 text-teal-700" aria-hidden />
            <span>
              Written by {model ?? "AI"} on {r.researchedAt?.slice(0, 10)} from the brand&apos;s public pages. AI can be
              wrong: check the sources below before relying on it.
            </span>
          </p>
          {r.status && r.status !== "ok" && (
            <p className="mt-2 text-[13px] text-amber-700">{RESEARCH_STATUS[r.status]}</p>
          )}
        </>
      ) : (
        <p className="text-[14px] text-muted">
          {r.status
            ? RESEARCH_STATUS[r.status]
            : "Not researched yet. Research runs after a successful website check, usually within the hour."}
        </p>
      )}
    </Panel>
  );
}

function ScoreReasons({ reasons, recommended }: { reasons: CompanyView["reasons"]; recommended: Offer | null }) {
  const offers = (Object.keys(reasons) as Offer[]).filter((o) => reasons[o]?.length);
  if (!offers.length) return null;
  offers.sort((a, b) => (a === recommended ? -1 : b === recommended ? 1 : 0));
  return (
    <div className="mt-5">
      <h3 className="text-[13px] font-semibold">Why these scores</h3>
      <dl className="mt-2 space-y-2 text-[13.5px]">
        {offers.map((o) => (
          <div key={o}>
            <dt className="font-semibold">{OFFERS[o].label}</dt>
            <dd>
              <ul className="list-disc pl-5 text-muted">
                {reasons[o]!.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
