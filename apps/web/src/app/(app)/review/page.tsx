"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, ExternalLink, ShieldCheck, ShieldAlert, X, Pencil, RotateCcw } from "lucide-react";
import {
  Badge,
  Button,
  CountryTag,
  EmptyState,
  FitMeter,
  OfferDot,
  PageHeader,
  Panel,
  TierBadge,
  cx,
} from "@/components/ui";
import { campaigns, companyById, drafts as seedDrafts, formatMoney } from "@/lib/mock-data";
import type { Draft } from "@/lib/types";

const REJECT_REASONS = ["Wrong offer", "Tone is off", "Fact not supported", "Wrong person", "Do not contact"];

export default function ReviewQueue() {
  const [queue, setQueue] = useState<Draft[]>(seedDrafts);
  const [idx, setIdx] = useState(0);
  // Edit and reject modes belong to one draft, so switching drafts resets them without an effect.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  // Unsaved edits, kept per draft so switching away and back keeps them.
  const [edits, setEdits] = useState<Record<string, { subject: string; body: string }>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [done, setDone] = useState({ approved: 0, rejected: 0 });

  const current = queue[idx];
  const company = current ? companyById(current.companyId) : null;
  const contact = company?.contacts.find((c) => c.id === current?.contactId);
  const campaign = campaigns.find((c) => c.id === current?.campaignId);

  const currentId = current?.id ?? null;
  const editing = editingId !== null && editingId === currentId;
  const rejecting = rejectingId !== null && rejectingId === currentId;
  const setEditing = useCallback((on: boolean) => setEditingId(on ? currentId : null), [currentId]);
  const setRejecting = useCallback((on: boolean) => setRejectingId(on ? currentId : null), [currentId]);

  const subject = current ? (edits[current.id]?.subject ?? current.subject) : "";
  const body = current ? (edits[current.id]?.body ?? current.body) : "";
  const saveEdit = (patch: Partial<{ subject: string; body: string }>) => {
    if (!current) return;
    setEdits((all) => ({ ...all, [current.id]: { subject, body, ...patch } }));
  };
  const discardEdits = () => {
    if (!current) return;
    setEdits(({ [current.id]: _discarded, ...rest }) => rest);
    setEditing(false);
  };

  const consentBlocked = contact?.basis.startsWith("Blocked") ?? false;
  const risky = contact?.verified === "risky";
  const blocked = consentBlocked || risky;
  const checks = useMemo(
    () =>
      contact
        ? [
            {
              ok: contact.verified === "valid",
              label: contact.verified === "valid" ? "Email verified" : "Email risky: verify again before sending",
            },
            {
              ok: !consentBlocked,
              label: consentBlocked
                ? "Consent required in the UK for this contact type"
                : `Lawful basis: ${contact.basis}`,
            },
            { ok: true, label: "Not on suppression list" },
            { ok: true, label: "Unsubscribe link and postal address added at send" },
          ]
        : [],
    [contact, consentBlocked],
  );

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2600);
  };

  const removeCurrent = useCallback(() => {
    setQueue((q) => q.filter((_, i) => i !== idx));
    setIdx((i) => Math.max(0, Math.min(i, queue.length - 2)));
  }, [idx, queue.length]);

  const approve = useCallback(() => {
    if (!current || blocked) return;
    flash(
      `Approved. Sends tomorrow at 10:00 ${company?.country === "GB" ? "UK" : company?.country === "AE" ? "Dubai" : "India"} time.`,
    );
    setDone((d) => ({ ...d, approved: d.approved + 1 }));
    removeCurrent();
  }, [current, blocked, company, removeCurrent]);

  const reject = (reason: string) => {
    flash(`Rejected: ${reason}. The Content agent will learn from this.`);
    setDone((d) => ({ ...d, rejected: d.rejected + 1 }));
    removeCurrent();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "a") approve();
      if (e.key === "e") setEditing(true);
      if (e.key === "r") setRejecting(true);
      if (e.key === "j") setIdx((i) => Math.min(queue.length - 1, i + 1));
      if (e.key === "k") setIdx((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [approve, queue.length, setEditing, setRejecting]);

  if (!current || !company || !contact) {
    return (
      <>
        <PageHeader title="Review queue" guide="review" />
        <EmptyState
          title="Queue cleared"
          body={`You approved ${done.approved} and rejected ${done.rejected} drafts. New drafts arrive as the Content agent finishes research.`}
          action={
            <Link href="/" className="font-semibold text-teal-700 hover:underline">
              Back to dashboard
            </Link>
          }
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        guide="review"
        title="Review queue"
        description="Every first message is checked by a person before it is sent. Approve, edit or reject; your edits teach the Content agent."
        actions={
          <span className="hidden text-[13px] text-muted md:inline">
            Keys: <Kbd>A</Kbd> approve <Kbd>E</Kbd> edit <Kbd>R</Kbd> reject <Kbd>J</Kbd>/<Kbd>K</Kbd> next and previous
          </span>
        }
      />

      <div className="grid items-start gap-5 xl:grid-cols-[260px_1fr_340px]">
        {/* queue list */}
        <Panel pad={false} className="h-fit xl:sticky xl:top-24">
          <div className="border-b border-line px-4 py-3 text-[13px] font-semibold text-muted">
            {queue.length} waiting, {done.approved} approved today
          </div>
          <ul className="max-h-[60vh] overflow-y-auto">
            {queue.map((d, i) => {
              const co = companyById(d.companyId);
              return (
                <li key={d.id}>
                  <button
                    onClick={() => setIdx(i)}
                    className={cx(
                      "flex w-full items-center gap-3 border-l-[3px] px-4 py-3 text-left",
                      i === idx ? "border-amber-600 bg-amber-50" : "border-transparent hover:bg-canvas",
                    )}
                  >
                    <TierBadge tier={co.tier} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold">{co.name}</div>
                      <div className="text-[12.5px] text-muted">
                        <OfferDot offer={d.offer} />
                      </div>
                    </div>
                    <CountryTag country={co.country} />
                  </button>
                </li>
              );
            })}
          </ul>
        </Panel>

        {/* the draft */}
        <Panel pad={false}>
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-6 py-4">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] text-muted">
                To {contact.name}, {contact.title} at{" "}
                <Link href={`/leads/${company.id}`} className="font-semibold text-ink hover:underline">
                  {company.name}
                </Link>
              </div>
              <div className="text-[12.5px] text-faint">
                {campaign?.name}, step {current.step} of {campaign?.steps.length}, {current.channel}
              </div>
            </div>
            <Badge tone="amber">Waiting for approval</Badge>
          </div>

          <div className="px-6 py-5">
            {editing ? (
              <div className="space-y-3">
                <input
                  aria-label="Subject"
                  value={subject}
                  onChange={(e) => saveEdit({ subject: e.target.value })}
                  className="h-11 w-full rounded-lg border border-line-strong px-3 text-[15px] font-semibold focus:border-teal-500 focus:outline-none"
                />
                <textarea
                  aria-label="Message body"
                  value={body}
                  onChange={(e) => saveEdit({ body: e.target.value })}
                  rows={16}
                  className="w-full rounded-lg border border-line-strong p-3 text-[15px] leading-relaxed focus:border-teal-500 focus:outline-none"
                />
              </div>
            ) : (
              <article className="max-w-[68ch]">
                <h2 className="mb-4 text-[18px] font-bold leading-snug">{subject}</h2>
                <div className="whitespace-pre-line text-[15px] leading-[1.7] text-ink">{body}</div>
              </article>
            )}
          </div>

          {rejecting && (
            <div className="border-t border-line bg-canvas px-6 py-4">
              <div className="mb-2 text-[13px] font-semibold">Why are you rejecting this draft?</div>
              <div className="flex flex-wrap gap-2">
                {REJECT_REASONS.map((r) => (
                  <Button key={r} size="sm" onClick={() => reject(r)}>
                    {r}
                  </Button>
                ))}
                <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-line px-6 py-4">
            <Button
              variant="primary"
              onClick={approve}
              disabled={blocked}
              title={blocked ? "Fix the failed send checks first" : undefined}
            >
              <Check size={16} /> {editing ? "Approve with edits" : "Approve"}
            </Button>
            {risky && !consentBlocked && (
              <Button onClick={() => flash("Re-verification started. The draft returns to the queue when it passes.")}>
                Verify email again
              </Button>
            )}
            {editing ? (
              <Button variant="ghost" onClick={discardEdits}>
                <RotateCcw size={15} /> Discard edits
              </Button>
            ) : (
              <Button onClick={() => setEditing(true)}>
                <Pencil size={15} /> Edit
              </Button>
            )}
            <Button variant="danger" onClick={() => setRejecting(true)}>
              <X size={16} /> Reject
            </Button>
            <span className="ml-auto text-[12.5px] text-faint">
              Drafted by {current.model}, cost ₹{current.costInr}
            </span>
          </div>
        </Panel>

        {/* why */}
        <div className="space-y-5">
          <Panel title="Why this message">
            <FitMeter fit={company.fit} recommended={current.offer} size="lg" />
            <ul className="mt-5 space-y-2 text-[13.5px] leading-snug text-ink">
              {current.reasoning.map((r) => (
                <li key={r} className="flex gap-2">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />
                  {r}
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="Facts the draft relies on">
            <ul className="space-y-3">
              {current.citedSignals.map((i) => {
                const s = company.signals[i];
                return (
                  <li key={i} className="text-[13.5px]">
                    <div className="font-semibold">{s.label}</div>
                    <div className="text-muted">{s.detail}</div>
                    <a
                      href={s.source}
                      onClick={(e) => e.preventDefault()}
                      className="mt-0.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-teal-700 hover:underline"
                    >
                      {s.source.replace("https://", "")} <ExternalLink size={12} />
                    </a>
                  </li>
                );
              })}
            </ul>
          </Panel>

          <Panel title="Send checks">
            <ul className="space-y-2.5 text-[13.5px]">
              {checks.map((c) => (
                <li key={c.label} className={cx("flex items-start gap-2", c.ok ? "text-ink" : "text-bad")}>
                  {c.ok ? (
                    <ShieldCheck size={16} className="mt-0.5 shrink-0 text-good" />
                  ) : (
                    <ShieldAlert size={16} className="mt-0.5 shrink-0" />
                  )}
                  {c.label}
                </li>
              ))}
            </ul>
            <div className="mt-4 border-t border-line pt-3 text-[12.5px] text-muted">
              {company.category}, {company.city}. Typical order {formatMoney(company.aov, company.country)}.
            </div>
          </Panel>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-3 text-[14px] font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="mx-0.5 rounded border border-line-strong bg-panel px-1.5 py-0.5 text-[11.5px] font-bold text-ink">
      {children}
    </kbd>
  );
}
