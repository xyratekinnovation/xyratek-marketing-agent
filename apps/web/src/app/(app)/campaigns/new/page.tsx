"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { Button, Field, OfferDot, PageHeader, Panel, cx, inputCls } from "@/components/ui";
import { COUNTRIES, OFFERS, companies, drafts } from "@/lib/mock-data";
import type { Country, Offer, Tier } from "@/lib/types";

const STEPS = ["Offer", "Audience", "Sequence", "Limits and review"] as const;
const ALL_CATS = Array.from(new Set(companies.map((c) => c.category)));
type Step = { day: number; channel: "Email" | "LinkedIn task" | "WhatsApp (opt-in)"; label: string };

export default function NewCampaign() {
  const [step, setStep] = useState(0);
  const [offer, setOffer] = useState<Offer>("configurator");
  const [countries, setCountries] = useState<Country[]>(["IN", "GB"]);
  const [cats, setCats] = useState<string[]>(["Furniture", "Jewellery"]);
  const [tiers, setTiers] = useState<Tier[]>(["A", "B"]);
  const [seq, setSeq] = useState<Step[]>([
    { day: 0, channel: "Email", label: "Intro with a 3D demo of a similar product" },
    { day: 4, channel: "LinkedIn task", label: "Connection note from founder" },
    { day: 8, channel: "Email", label: "Returns and conversion angle" },
  ]);
  const [cap, setCap] = useState(50);
  const [created, setCreated] = useState(false);

  const audience = useMemo(
    () => companies.filter((c) => countries.includes(c.country) && cats.includes(c.category) && tiers.includes(c.tier)),
    [countries, cats, tiers],
  );
  const blockedCount = audience.filter((c) => c.contacts.every((p) => p.basis.startsWith("Blocked"))).length;
  const sample = drafts.find((d) => d.offer === offer) ?? drafts[0];

  const toggle = <T,>(arr: T[], v: T, set: (x: T[]) => void) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const chip = (on: boolean) =>
    cx(
      "h-9 rounded-lg border px-3 text-[13.5px] font-semibold",
      on ? "border-teal-600 bg-teal-50 text-teal-700" : "border-line-strong bg-panel text-muted hover:text-ink",
    );

  if (created)
    return (
      <>
        <PageHeader title="Campaign created as a draft" />
        <Panel>
          <p className="text-[15px]">
            The Strategist and Content agents are now drafting messages for {audience.length * 4} brands. First drafts
            land in the review queue within the hour. Nothing is sent until you approve it.
          </p>
          <div className="mt-4 flex gap-2">
            <Link
              href="/review"
              className="inline-flex h-10 items-center rounded-lg bg-teal-600 px-4 text-[14px] font-semibold text-white"
            >
              Open review queue
            </Link>
            <Link
              href="/campaigns"
              className="inline-flex h-10 items-center rounded-lg border border-line-strong px-4 text-[14px] font-semibold"
            >
              All campaigns
            </Link>
          </div>
        </Panel>
      </>
    );

  return (
    <>
      <PageHeader
        guide="newCampaign"
        title="New campaign"
        description="Pick the offer, choose who to reach, set the sequence. The agents write each message for each brand."
      />

      <ol className="mb-6 flex flex-wrap gap-2">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              onClick={() => setStep(i)}
              className={cx(
                "flex h-9 items-center gap-2 rounded-lg px-3 text-[13.5px] font-semibold",
                i === step
                  ? "bg-teal-900 text-white"
                  : i < step
                    ? "bg-teal-50 text-teal-700"
                    : "bg-panel text-muted ring-1 ring-line",
              )}
            >
              {i < step ? <Check size={14} /> : <span className="tabular">{i + 1}</span>} {s}
            </button>
          </li>
        ))}
      </ol>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Panel>
          {step === 0 && (
            <div className="grid gap-3 md:grid-cols-3">
              {(Object.keys(OFFERS) as Offer[]).map((o) => (
                <button
                  key={o}
                  onClick={() => setOffer(o)}
                  className={cx(
                    "rounded-[var(--radius-box)] border p-4 text-left",
                    offer === o ? "border-teal-600 ring-2 ring-teal-100" : "border-line hover:border-line-strong",
                  )}
                >
                  <OfferDot offer={o} label={false} />
                  <div className="mt-2 text-[15px] font-semibold">{OFFERS[o].label}</div>
                  <div className="mt-1 text-[13px] text-muted">{OFFERS[o].pitch}</div>
                </button>
              ))}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <Field label="Countries">
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(COUNTRIES) as Country[]).map((c) => (
                    <button
                      key={c}
                      className={chip(countries.includes(c))}
                      onClick={() => toggle(countries, c, setCountries)}
                    >
                      {COUNTRIES[c].name}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Categories">
                <div className="flex flex-wrap gap-2">
                  {ALL_CATS.map((c) => (
                    <button key={c} className={chip(cats.includes(c))} onClick={() => toggle(cats, c, setCats)}>
                      {c}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Lead tiers" hint="Tier C leads stay in the database but are not contacted.">
                <div className="flex gap-2">
                  {(["A", "B", "C"] as Tier[]).map((t) => (
                    <button key={t} className={chip(tiers.includes(t))} onClick={() => toggle(tiers, t, setTiers)}>
                      Tier {t}
                    </button>
                  ))}
                </div>
              </Field>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              {seq.map((s, i) => (
                <div key={i} className="grid grid-cols-[80px_170px_1fr_40px] items-center gap-2">
                  <input
                    aria-label="Day"
                    type="number"
                    min={0}
                    value={s.day}
                    onChange={(e) => setSeq(seq.map((x, j) => (j === i ? { ...x, day: Number(e.target.value) } : x)))}
                    className={inputCls}
                  />
                  <select
                    aria-label="Channel"
                    value={s.channel}
                    onChange={(e) =>
                      setSeq(seq.map((x, j) => (j === i ? { ...x, channel: e.target.value as Step["channel"] } : x)))
                    }
                    className={inputCls}
                  >
                    <option>Email</option>
                    <option>LinkedIn task</option>
                    <option>WhatsApp (opt-in)</option>
                  </select>
                  <input
                    aria-label="Step goal"
                    value={s.label}
                    onChange={(e) => setSeq(seq.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                    className={inputCls}
                  />
                  <button
                    aria-label="Remove step"
                    onClick={() => setSeq(seq.filter((_, j) => j !== i))}
                    className="flex h-10 items-center justify-center rounded-lg text-faint hover:bg-bad-50 hover:text-bad"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              <Button
                size="sm"
                onClick={() =>
                  setSeq([...seq, { day: (seq.at(-1)?.day ?? 0) + 4, channel: "Email", label: "Follow-up" }])
                }
              >
                <Plus size={14} /> Add step
              </Button>
              <p className="text-[12.5px] text-faint">
                LinkedIn steps create a task with an AI-written note; a person sends it. WhatsApp steps only run for
                leads who opted in.
              </p>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <Field
                label="Daily email cap for this campaign"
                hint="Split across ready mailboxes. Each mailbox also has its own cap."
              >
                <input
                  type="number"
                  value={cap}
                  onChange={(e) => setCap(Number(e.target.value))}
                  className={cx(inputCls, "w-40")}
                />
              </Field>
              <ul className="space-y-1.5 text-[14px]">
                <li>
                  <strong>{audience.length * 21}</strong> brands match (sample shows {audience.length}).
                </li>
                <li className={blockedCount ? "text-bad" : "text-muted"}>
                  {blockedCount
                    ? `${blockedCount * 21} skipped: UK contacts that need prior consent.`
                    : "No contacts blocked by country rules."}
                </li>
                <li className="text-muted">Sends pause automatically if bounces pass 3% or complaints pass 0.1%.</li>
                <li className="text-muted">Every first message waits for approval in the review queue.</li>
              </ul>
              <Button variant="primary" onClick={() => setCreated(true)}>
                Create campaign as draft
              </Button>
            </div>
          )}

          {step < 3 && (
            <div className="mt-6 flex justify-between border-t border-line pt-4">
              <Button variant="ghost" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0}>
                Back
              </Button>
              <Button variant="primary" onClick={() => setStep(step + 1)}>
                Continue
              </Button>
            </div>
          )}
        </Panel>

        <Panel title="Preview: first email for one brand">
          <div className="mb-3 text-[12.5px] text-muted">
            Sample written for a {OFFERS[offer].short.toLowerCase()} lead. Each brand gets its own.
          </div>
          <div className="text-[15px] font-bold">{sample.subject}</div>
          <div className="mt-3 max-h-[420px] overflow-y-auto whitespace-pre-line text-[14px] leading-[1.65] text-ink">
            {sample.body}
          </div>
        </Panel>
      </div>
    </>
  );
}
