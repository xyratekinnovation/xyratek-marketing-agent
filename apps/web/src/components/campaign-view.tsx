"use client";

import { AlertTriangle, RefreshCw, Sparkles } from "lucide-react";
import { MODEL_INFO } from "@xyratek/ai/catalog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { can, useAccount } from "@/components/account";
import { StepsEditor } from "@/components/steps-editor";
import { Badge, Button, CountryTag, cx, inputCls, OfferDot, PageHeader, Panel, TierBadge } from "@/components/ui";
import { EmailDrafts } from "@/components/email-drafts";
import { GateSummary } from "@/components/gate-summary";
import {
  type Campaign,
  type CampaignGate,
  type CampaignMessage,
  type CampaignStep,
  CHANNEL_WORDS,
  sameSteps,
  sendingDays,
  STATUS_WORDS,
  stepProblems,
} from "@/lib/campaigns";

type Result = Promise<{ error?: string }>;

/** The server actions behind the buttons. */

/** What a brand's place in the campaign means, after its name. */
const BRAND_STATUS_WORDS: Record<string, string> = {
  removed: " · removed",
  in_sequence: " · emailed, follow-ups to come",
  finished: " · emails ended",
};

export interface CampaignEditor {
  update: (id: string, body: { name?: string; steps?: CampaignStep[]; dailyCap?: number }) => Result;
  refresh: (id: string) => Result;
  requestPlan: (id: string) => Result;
  requestDrafts: (id: string) => Result;
  start: (id: string) => Result;
  pause: (id: string) => Result;
  brands: (id: string, companyIds: string[], action: "remove" | "restore") => Result;
  remove: (id: string) => Result;
}

const planModelWords = (m: string | null) => {
  if (!m) return null;
  const ai = m.split("+")[1];
  return ai
    ? `Planned with ${MODEL_INFO[ai]?.name ?? ai}, within fixed rules`
    : "Planned by fixed rules (no AI key yet)";
};

export function CampaignView({
  campaign: c,
  messages,
  gate,
  editor,
}: {
  campaign: Campaign;
  messages: CampaignMessage[];
  gate: CampaignGate | null;
  editor: CampaignEditor;
}) {
  const router = useRouter();
  const account = useAccount();
  const canRun = c.status !== "completed" && can(account?.role, "edit_targeting");
  const canEdit = c.status === "draft" && canRun;
  const [confirmStart, setConfirmStart] = useState(false);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string }>();
  const [editing, setEditing] = useState(false);
  const [steps, setSteps] = useState(c.steps);
  const [cap, setCap] = useState(c.dailyCap);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);

  // While the strategist works, look again every 10 seconds.
  const drafting = c.draftsRequested && c.drafts.drafted + c.drafts.skipped < Math.min(c.dailyCap * 2, c.brands);
  useEffect(() => {
    if (!c.planPending && !drafting) return;
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [c.planPending, drafting, router]);

  const run = (fn: () => Result, done: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setMessage(r.error ? { tone: "bad", text: r.error } : { tone: "ok", text: done });
      if (!r.error) {
        after?.();
        router.refresh();
      }
    });

  const planned = c.audience.filter((b) => b.status !== "removed");
  const removed = c.audience.filter((b) => b.status === "removed");
  const suggestion = c.plan?.suggestedSteps;
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // A brand whose emails have ended cannot be taken out; the rest can (taking one out stops its follow-ups).
  const selectedPlanned = planned
    .filter((b) => selected.has(b.companyId) && b.status !== "finished")
    .map((b) => b.companyId);
  const selectedRemoved = removed.filter((b) => selected.has(b.companyId)).map((b) => b.companyId);

  return (
    <>
      <PageHeader
        guide="campaign"
        title={c.name}
        description="Check the strategist's plan, the sequence and who is on the list, write the first emails, and start the campaign. Every email waits for review, then passes the compliance gate before it is sent."
        actions={
          (canEdit || canRun) && (
            <>
              {canRun && c.status === "active" && (
                <Button
                  disabled={pending}
                  onClick={() => run(() => editor.pause(c.id), "Paused. Nothing more goes out from this campaign.")}
                >
                  Pause campaign
                </Button>
              )}
              {canRun &&
                c.status !== "active" &&
                (confirmStart ? (
                  <>
                    <Button
                      variant="primary"
                      disabled={pending}
                      onClick={() =>
                        run(
                          () => editor.start(c.id),
                          "Started. Approved emails go out one at a time, each after the compliance gate passes.",
                          () => setConfirmStart(false),
                        )
                      }
                    >
                      Yes, start sending
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirmStart(false)}>
                      Not yet
                    </Button>
                  </>
                ) : (
                  <Button variant="primary" disabled={pending} onClick={() => setConfirmStart(true)}>
                    {c.status === "paused" ? "Resume campaign" : "Start campaign"}
                  </Button>
                ))}
              {canEdit && (
                <Button
                  disabled={pending}
                  onClick={() => run(() => editor.refresh(c.id), "Audience chosen again with today's scores.")}
                >
                  <RefreshCw size={15} aria-hidden /> Refresh audience
                </Button>
              )}
              {!canEdit ? null : confirmDelete ? (
                <>
                  <Button
                    variant="danger"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const r = await editor.remove(c.id);
                        if (r.error) setMessage({ tone: "bad", text: r.error });
                        else router.push("/campaigns");
                      })
                    }
                  >
                    Yes, delete this draft
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                    Keep it
                  </Button>
                </>
              ) : (
                <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                  Delete draft
                </Button>
              )}
            </>
          )
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3 text-[13.5px] text-muted">
        <Badge tone={c.status === "draft" ? "amber" : c.status === "active" ? "good" : "neutral"}>
          {STATUS_WORDS[c.status]}
        </Badge>
        <OfferDot offer={c.offer} />
        {c.countries.map((x) => (
          <CountryTag key={x} country={x} withName />
        ))}
        <span>Tiers {c.tiers.join(", ")}</span>
        <span>{c.categories.length ? c.categories.join(", ") : "All categories"}</span>
        {c.icpName && <span>Profile: {c.icpName}</span>}
        <Link href="/campaigns" className="text-teal-700 hover:underline">
          All campaigns
        </Link>
      </div>

      {message && (
        <p
          role="status"
          className={cx(
            "mb-5 rounded-lg border px-4 py-3 text-[13.5px]",
            message.tone === "ok"
              ? "border-teal-100 bg-teal-50 text-teal-700"
              : "border-transparent bg-bad-50 text-bad",
          )}
        >
          {message.text}
        </p>
      )}

      <div className="mb-6 grid gap-5 lg:grid-cols-2">
        <Panel
          title={
            <span className="inline-flex items-center gap-2">
              <Sparkles size={15} aria-hidden className="text-teal-700" /> Strategist&apos;s plan
            </span>
          }
          action={
            canEdit && (
              <Button
                size="sm"
                disabled={pending || c.planPending}
                onClick={() =>
                  run(() => editor.requestPlan(c.id), "Asked the strategist; the plan updates within a minute.")
                }
              >
                Ask again
              </Button>
            )
          }
        >
          {c.planPending ? (
            <p className="text-[14px] text-muted" role="status">
              The strategist is working on a plan. It usually takes under a minute; this page updates by itself.
            </p>
          ) : !c.plan ? (
            <p className="text-[14px] text-muted">No plan yet.</p>
          ) : (
            <div className="space-y-4 text-[14px]">
              <p className="leading-relaxed">{c.plan.summary}</p>
              {c.plan.warnings.length > 0 && (
                <ul className="space-y-1">
                  {c.plan.warnings.map((w) => (
                    <li key={w} className="flex gap-1.5 text-[13.5px] text-amber-700">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden /> {w}
                    </li>
                  ))}
                </ul>
              )}
              {suggestion && (
                <div>
                  <div className="mb-1.5 text-[12.5px] font-semibold text-muted">Suggested sequence</div>
                  <ol className="space-y-1 text-[13.5px]">
                    {suggestion.map((s, i) => (
                      <li key={i}>
                        <span className="font-bold text-teal-700">Day {s.day}</span>{" "}
                        <span className="text-muted">{CHANNEL_WORDS[s.channel]}:</span> {s.goal}
                      </li>
                    ))}
                  </ol>
                  {canEdit &&
                    (sameSteps(suggestion, c.steps) ? (
                      <p className="mt-2 text-[12.5px] text-muted">The campaign uses this sequence.</p>
                    ) : (
                      <Button
                        size="sm"
                        className="mt-2.5"
                        disabled={pending}
                        onClick={() =>
                          run(
                            () => editor.update(c.id, { steps: suggestion }),
                            "The campaign now uses the suggested sequence.",
                            () => setSteps(suggestion),
                          )
                        }
                      >
                        Use this sequence
                      </Button>
                    ))}
                </div>
              )}
              <p className="text-[12.5px] text-faint">
                {planModelWords(c.planModel)}. It saw brands&apos; public facts only, never people.
              </p>
            </div>
          )}
        </Panel>

        <Panel
          title="Sequence and limit"
          action={
            canEdit &&
            !editing && (
              <Button size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
            )
          }
        >
          {editing ? (
            <div className="space-y-4">
              <StepsEditor steps={steps} onChange={setSteps} disabled={pending} />
              <label className="flex items-center gap-3 text-[13.5px]">
                <span className="font-semibold">First emails a day</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={cap}
                  onChange={(e) => setCap(Number(e.target.value))}
                  className={cx(inputCls, "w-28")}
                />
              </label>
              <div className="flex gap-2">
                <Button
                  variant="primary"
                  disabled={pending || stepProblems(steps).length > 0 || cap < 1 || cap > 100}
                  onClick={() =>
                    run(
                      () => editor.update(c.id, { steps, dailyCap: cap }),
                      "Saved.",
                      () => setEditing(false),
                    )
                  }
                >
                  Save
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setSteps(c.steps);
                    setCap(c.dailyCap);
                    setEditing(false);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-[14px]">
              <ol className="space-y-1.5">
                {c.steps.map((s, i) => (
                  <li key={i}>
                    <span className="font-bold text-teal-700">Day {s.day}</span>{" "}
                    <span className="text-muted">{CHANNEL_WORDS[s.channel]}:</span> {s.goal}
                  </li>
                ))}
              </ol>
              <p className="text-[13.5px] text-muted">
                Up to {c.dailyCap} first emails a day: about {sendingDays(planned.length, c.dailyCap)} sending days for{" "}
                {planned.length} brands.
              </p>
            </div>
          )}
        </Panel>
      </div>

      <EmailDrafts
        campaign={c}
        messages={messages}
        drafting={drafting}
        canEdit={canRun}
        pending={pending}
        onRequest={() =>
          run(
            () => editor.requestDrafts(c.id),
            "The drafting agent has started; the first emails appear here within a few minutes.",
          )
        }
      />

      {gate && gate.items.length > 0 && <GateSummary gate={gate} />}

      <Panel
        pad={false}
        title={`Who is on the list (${planned.length})`}
        action={
          canRun && (
            <span className="flex gap-2">
              <Button
                size="sm"
                disabled={pending || !selectedPlanned.length}
                onClick={() =>
                  run(
                    () => editor.brands(c.id, selectedPlanned, "remove"),
                    `${selectedPlanned.length} removed. They stay out, even after a refresh.`,
                    () => setSelected(new Set()),
                  )
                }
              >
                Remove selected
              </Button>
              {removed.length > 0 && (
                <Button
                  size="sm"
                  disabled={pending || !selectedRemoved.length}
                  onClick={() =>
                    run(
                      () => editor.brands(c.id, selectedRemoved, "restore"),
                      `${selectedRemoved.length} put back.`,
                      () => setSelected(new Set()),
                    )
                  }
                >
                  Put back
                </Button>
              )}
            </span>
          )
        }
      >
        <div className={cx("overflow-x-auto", pending && "opacity-60")}>
          <table className="w-full min-w-[760px] text-[14px]">
            <thead>
              <tr className="text-left text-[12.5px] text-muted">
                {canRun && (
                  <th className="w-10 px-4 py-3">
                    <span className="sr-only">Select</span>
                  </th>
                )}
                <th className={cx("py-3 font-semibold", canRun ? "px-2" : "px-5")}>#</th>
                <th className="px-3 py-3 font-semibold">Brand</th>
                <th className="px-3 py-3 font-semibold">Fit</th>
                <th className="px-3 py-3 font-semibold">What to lead with</th>
              </tr>
            </thead>
            <tbody>
              {c.audience.map((b) => (
                <tr
                  key={b.companyId}
                  className={cx("border-t border-line align-top", b.status === "removed" && "text-faint")}
                >
                  {canRun && (
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${b.name}`}
                        checked={selected.has(b.companyId)}
                        onChange={() => toggle(b.companyId)}
                        className="accent-teal-600"
                      />
                    </td>
                  )}
                  <td className={cx("tabular py-3", canRun ? "px-2" : "px-5")}>
                    {b.status === "removed" ? "–" : planned.indexOf(b) + 1}
                  </td>
                  <td className="px-3 py-3">
                    <Link href={`/leads/${b.companyId}`} className="font-semibold hover:text-teal-700 hover:underline">
                      {b.name}
                    </Link>
                    <div className="text-[12.5px] text-muted">
                      {b.country} · {b.category ?? "–"}
                      {BRAND_STATUS_WORDS[b.status] ?? ""}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <span className="flex items-center gap-2">
                      <span className="tabular">{b.score}</span>
                      <TierBadge tier={b.tier} />
                    </span>
                  </td>
                  <td className="px-3 py-3 text-[13.5px]">
                    {b.angle ?? (c.planPending ? "Waiting for the strategist" : "–")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {c.audience.length === 0 && (
            <p className="px-5 py-10 text-center text-[14px] text-muted">
              No brands on the list. Refresh the audience after more brands are scored, or start a wider campaign.
            </p>
          )}
        </div>
      </Panel>
    </>
  );
}
