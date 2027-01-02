"use client";

import { Check, ExternalLink, Pencil, RefreshCw, RotateCcw, ShieldAlert, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { can, useAccount } from "@/components/account";
import { Badge, Button, CountryTag, cx, EmptyState, OfferDot, PageHeader, Panel, TierBadge } from "@/components/ui";
import { draftedByWords } from "@/lib/campaigns";
import { REJECT_REASONS, type RejectReason, type ReviewItem } from "@/lib/review";

type Result = Promise<{ error?: string }>;

/** The server actions behind the buttons; left out in the static preview, where nothing is saved. */
export interface ReviewEditor {
  approve: (id: string, edits?: { subject?: string; body?: string }) => Result;
  reject: (id: string, reason: RejectReason, note?: string) => Result;
  redraft: (id: string) => Result;
}

export function ReviewQueue({
  items,
  total,
  notice,
  editor,
}: {
  items: ReviewItem[];
  total: number;
  notice?: string;
  editor?: ReviewEditor;
}) {
  const router = useRouter();
  const account = useAccount();
  const canReview = !editor || can(account?.role, "review");
  const [queue, setQueue] = useState(items);
  const [idx, setIdx] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [edits, setEdits] = useState<Record<string, { subject: string; body: string }>>({});
  const [toast, setToast] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [done, setDone] = useState({ approved: 0, rejected: 0 });
  const [pending, start] = useTransition();

  // New items from the server (after a refresh) replace the list.
  const [seen, setSeen] = useState(items);
  if (seen !== items) {
    setSeen(items);
    setQueue(items);
    setIdx(0);
  }

  const current = queue[idx];
  const currentId = current?.id ?? null;
  const editing = editingId !== null && editingId === currentId;
  const rejecting = rejectingId !== null && rejectingId === currentId;
  const subject = current ? (edits[current.id]?.subject ?? current.subject) : "";
  const body = current ? (edits[current.id]?.body ?? current.body) : "";
  const blocked = current?.checks.some((c) => !c.ok) ?? false;

  const flash = (tone: "ok" | "bad", text: string) => {
    setToast({ tone, text });
    setTimeout(() => setToast(null), 3200);
  };

  const removeCurrent = useCallback(() => {
    setQueue((q) => {
      const next = q.filter((_, i) => i !== idx);
      setIdx((i) => Math.max(0, Math.min(i, next.length - 1)));
      if (next.length === 0 && total > items.length) router.refresh();
      return next;
    });
  }, [idx, total, items.length, router]);

  const act = useCallback(
    (fn: () => Result, ok: string, after: () => void) =>
      start(async () => {
        const r = await fn();
        if (r.error) {
          flash("bad", r.error);
          return;
        }
        flash("ok", ok);
        after();
        removeCurrent();
      }),
    [removeCurrent],
  );

  const approve = useCallback(() => {
    if (!current || blocked || pending || !canReview) return;
    const edited = edits[current.id];
    const changes =
      edited && (edited.subject !== current.subject || edited.body !== current.body)
        ? { subject: edited.subject, body: edited.body }
        : undefined;
    if (!editor) {
      flash("ok", "Approved (sample only: nothing is saved).");
      setDone((d) => ({ ...d, approved: d.approved + 1 }));
      removeCurrent();
      return;
    }
    act(
      () => editor.approve(current.id, changes),
      changes ? "Approved with your edits. It waits for sending." : "Approved. It waits for sending.",
      () => {
        setDone((d) => ({ ...d, approved: d.approved + 1 }));
        setEditingId(null);
      },
    );
  }, [current, blocked, pending, canReview, edits, editor, act, removeCurrent]);

  const reject = (reason: RejectReason) => {
    if (!current) return;
    const words = REJECT_REASONS.find((r) => r.value === reason)!;
    if (!editor) {
      flash("ok", `Rejected: ${words.label} (sample only).`);
      setDone((d) => ({ ...d, rejected: d.rejected + 1 }));
      removeCurrent();
      return;
    }
    act(
      () => editor.reject(current.id, reason, note.trim() || undefined),
      `Rejected: ${words.label}. ${words.effect}`,
      () => {
        setDone((d) => ({ ...d, rejected: d.rejected + 1 }));
        setRejectingId(null);
        setNote("");
      },
    );
  };

  const redraft = () => {
    if (!current || !editor) return;
    act(
      () => editor.redraft(current.id),
      "Thrown away. A new draft arrives within about two minutes.",
      () => {},
    );
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.metaKey || e.ctrlKey) return;
      if (e.key === "a") approve();
      if (e.key === "e") setEditingId(currentId);
      if (e.key === "r") setRejectingId(currentId);
      if (e.key === "j") setIdx((i) => Math.min(queue.length - 1, i + 1));
      if (e.key === "k") setIdx((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [approve, queue.length, currentId]);

  const header = (
    <PageHeader
      guide="review"
      sample={!editor}
      title="Review queue"
      description="Every email the drafting agent writes waits here. Nothing reaches a brand until a person approves it."
      actions={
        current && (
          <span className="hidden text-[13px] text-muted md:inline">
            Keys: <Kbd>A</Kbd> approve <Kbd>E</Kbd> edit <Kbd>R</Kbd> reject <Kbd>J</Kbd>/<Kbd>K</Kbd> next and previous
          </span>
        )
      }
    />
  );

  if (!current) {
    return (
      <>
        {header}
        {notice && <Notice text={notice} />}
        <EmptyState
          title={done.approved + done.rejected ? "Queue cleared" : "Nothing to review"}
          body={
            done.approved + done.rejected
              ? `You approved ${done.approved} and rejected ${done.rejected}. New drafts arrive as the drafting agent writes them.`
              : "Emails appear here once someone presses Write first emails on a campaign."
          }
          action={
            <Link href="/campaigns" className="font-semibold text-teal-700 hover:underline">
              Go to Campaigns
            </Link>
          }
        />
      </>
    );
  }

  return (
    <>
      {header}
      {notice && <Notice text={notice} />}
      {editor && !canReview && (
        <Notice text="Only reviewers, growth managers and admins can approve or reject. You can read the emails." />
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[260px_1fr_340px]">
        <Panel pad={false} className="h-fit xl:sticky xl:top-24">
          <div className="border-b border-line px-4 py-3 text-[13px] font-semibold text-muted">
            {Math.max(queue.length, total - done.approved - done.rejected)} waiting · {done.approved} approved now
          </div>
          <ul className="max-h-[60vh] overflow-y-auto">
            {queue.map((d, i) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => setIdx(i)}
                  aria-current={i === idx ? "true" : undefined}
                  className={cx(
                    "flex w-full items-center gap-3 border-l-[3px] px-4 py-3 text-left",
                    i === idx ? "border-amber-600 bg-amber-50" : "border-transparent hover:bg-canvas",
                  )}
                >
                  <TierBadge tier={d.tier} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-semibold">{d.brand}</div>
                    <div className="truncate text-[12.5px] text-muted">{d.campaignName}</div>
                  </div>
                  <CountryTag country={d.country} />
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel pad={false}>
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-6 py-4">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] text-muted">
                To{" "}
                {current.contact
                  ? `${current.contact.name}${current.contact.title ? `, ${current.contact.title}` : ""}`
                  : "nobody"}{" "}
                at{" "}
                <Link href={`/leads/${current.companyId}`} className="font-semibold text-ink hover:underline">
                  {current.brand}
                </Link>
                {current.contact && <span className="text-faint"> · {current.contact.email}</span>}
              </div>
              <div className="text-[12.5px] text-faint">
                {editor ? (
                  <Link href={`/campaigns/${current.campaignId}`} className="hover:underline">
                    {current.campaignName}
                  </Link>
                ) : (
                  current.campaignName
                )}
                , email {current.step + 1}: {current.stepGoal}
              </div>
              {current.step > 0 && (
                <div className="mt-1 text-[12.5px] text-muted">
                  Follow-up: it goes to the same person, as a reply in the thread of the first email, once it is due. If
                  the brand answers first, it is cancelled.
                </div>
              )}
            </div>
            <Badge tone="amber">Waiting for approval</Badge>
          </div>

          <div className="px-6 py-5">
            {editing ? (
              <div className="space-y-3">
                <input
                  aria-label="Subject"
                  value={subject}
                  onChange={(e) => setEdits((all) => ({ ...all, [current.id]: { subject: e.target.value, body } }))}
                  className="h-11 w-full rounded-lg border border-line-strong px-3 text-[15px] font-semibold focus:border-teal-500 focus:outline-none"
                />
                <textarea
                  aria-label="Message body"
                  value={body}
                  onChange={(e) => setEdits((all) => ({ ...all, [current.id]: { subject, body: e.target.value } }))}
                  rows={16}
                  className="w-full rounded-lg border border-line-strong p-3 text-[15px] leading-relaxed focus:border-teal-500 focus:outline-none"
                />
                <p className="text-[12.5px] text-faint">
                  Keep the last line (“Not relevant? Reply …”) as it is: it lets people stop further emails.
                </p>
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
              <div className="mb-2 text-[13px] font-semibold">Why are you rejecting this email?</div>
              <label className="mb-3 block text-[13px]">
                <span className="text-muted">Note for the team (optional)</span>
                <input
                  value={note}
                  maxLength={500}
                  onChange={(e) => setNote(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-line-strong px-3 text-[14px] focus:border-teal-500 focus:outline-none"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                {REJECT_REASONS.map((r) => (
                  <Button key={r.value} size="sm" disabled={pending} onClick={() => reject(r.value)} title={r.effect}>
                    {r.label}
                  </Button>
                ))}
                <Button size="sm" variant="ghost" onClick={() => setRejectingId(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-line px-6 py-4">
            <Button
              variant="primary"
              onClick={approve}
              disabled={blocked || pending || !canReview}
              title={blocked ? "A check failed: reject this email instead" : undefined}
            >
              <Check size={16} aria-hidden /> {editing ? "Approve with edits" : "Approve"}
            </Button>
            {editing ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setEdits(({ [current.id]: _gone, ...rest }) => rest);
                  setEditingId(null);
                }}
              >
                <RotateCcw size={15} aria-hidden /> Discard edits
              </Button>
            ) : (
              <Button onClick={() => setEditingId(current.id)} disabled={!canReview}>
                <Pencil size={15} aria-hidden /> Edit
              </Button>
            )}
            <Button variant="danger" onClick={() => setRejectingId(current.id)} disabled={!canReview}>
              <X size={16} aria-hidden /> Reject
            </Button>
            {editor && (
              <Button variant="ghost" onClick={redraft} disabled={pending || !canReview}>
                <RefreshCw size={15} aria-hidden /> Write again
              </Button>
            )}
            <span className="ml-auto text-[12.5px] text-faint">{draftedByWords(current.model)}</span>
          </div>
        </Panel>

        <div className="space-y-5">
          <Panel title="Facts the email relies on">
            {current.citations.length ? (
              <ul className="space-y-3">
                {current.citations.map((s) => (
                  <li key={s.label} className="text-[13.5px]">
                    <div className="font-semibold">{s.label}</div>
                    <a
                      href={s.sourceUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="mt-0.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-teal-700 hover:underline"
                    >
                      {s.sourceUrl.replace(/^https?:\/\//, "")} <ExternalLink size={12} aria-hidden />
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13.5px] text-muted">None: the email is generic. Consider rejecting it.</p>
            )}
            {current.angle && (
              <p className="mt-4 border-t border-line pt-3 text-[13px] text-muted">Strategist: {current.angle}</p>
            )}
          </Panel>

          {current.warnings.length > 0 && (
            <Panel title="Check before approving">
              <ul className="space-y-2 text-[13.5px] text-amber-700">
                {current.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel title="Send checks">
            <ul className="space-y-2.5 text-[13.5px]">
              {current.checks.map((c) => (
                <li key={c.label} className={cx("flex items-start gap-2", c.ok ? "text-ink" : "text-bad")}>
                  {c.ok ? (
                    <ShieldCheck size={16} className="mt-0.5 shrink-0 text-good" aria-hidden />
                  ) : (
                    <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
                  )}
                  {c.label}
                </li>
              ))}
            </ul>
            <div className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-[12.5px] text-muted">
              <OfferDot offer={current.offer} /> · {current.category ?? "Category unknown"} · fit {current.score}
            </div>
          </Panel>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className={cx(
            "fixed bottom-6 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-lg px-4 py-3 text-[14px] font-medium text-white shadow-lg",
            toast.tone === "ok" ? "bg-ink" : "bg-bad",
          )}
        >
          {toast.text}
        </div>
      )}
    </>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <p role="status" className="mb-5 rounded-lg border border-line bg-canvas px-4 py-3 text-[13.5px] text-muted">
      {text}
    </p>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="mx-0.5 rounded border border-line-strong bg-panel px-1.5 py-0.5 text-[11.5px] font-bold text-ink">
      {children}
    </kbd>
  );
}
