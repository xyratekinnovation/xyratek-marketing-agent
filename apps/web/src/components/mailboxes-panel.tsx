"use client";

import type { Schemas } from "@xyratek/api-client";
import { Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { can, useAccount } from "@/components/account";
import { Badge, Button, inputCls, Panel } from "@/components/ui";

type Mailboxes = Schemas["MailboxesDto"];
type Result = Promise<{ error?: string }>;

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "never";

/** A test email was asked for and has not gone out since. */
const testWaiting = (m: { testRequestedAt: string | null; testSentAt: string | null }) =>
  !!m.testRequestedAt && (!m.testSentAt || m.testSentAt < m.testRequestedAt);

/** Settings > Mailboxes: connect a Gmail mailbox with Google sign-in, set its daily limit, or disconnect it. */
export function MailboxesPanel({
  mailboxes,
  notice,
  connect,
  setLimit,
  remove,
  test,
}: {
  mailboxes: Mailboxes;
  /** After coming back from Google: what happened. */
  notice?: { tone: "ok" | "bad"; text: string };
  connect: () => Promise<{ url?: string; error?: string }>;
  setLimit: (id: string, dailyLimit: number) => Result;
  remove: (id: string) => Result;
  /** Ask for a test email from the mailbox to itself. */
  test: (id: string) => Result;
}) {
  const router = useRouter();
  const account = useAccount();
  const isAdmin = can(account?.role, "manage_team");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const run = (fn: () => Result) =>
    start(async () => {
      const r = await fn();
      setError(r.error);
      if (!r.error) router.refresh();
    });

  return (
    <div className="space-y-5">
      {notice && (
        <p
          role="status"
          className={
            notice.tone === "ok"
              ? "rounded-lg border border-teal-100 bg-teal-50 px-4 py-3 text-[13.5px] text-teal-700"
              : "rounded-lg bg-bad-50 px-4 py-3 text-[13.5px] text-bad"
          }
        >
          {notice.text}
        </p>
      )}
      <Panel
        pad={false}
        title="Sending mailboxes"
        action={
          isAdmin &&
          mailboxes.canConnect && (
            <Button
              size="sm"
              variant="primary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await connect();
                  if (r.url) window.location.assign(r.url);
                  else setError(r.error);
                })
              }
            >
              <Mail size={15} aria-hidden /> Connect Gmail
            </Button>
          )
        }
      >
        {!mailboxes.canConnect && (
          <p className="border-b border-line px-5 py-3 text-[13.5px] text-amber-700">
            A mailbox cannot be connected yet. {mailboxes.missing} See docs/sending.md for the Google setup steps.
          </p>
        )}
        {mailboxes.data.length === 0 ? (
          <p className="px-5 py-8 text-center text-[14px] text-muted">
            No mailbox connected.{" "}
            {isAdmin
              ? "Press Connect Gmail and sign in as the sending address (kishore@xyratek.in)."
              : "An admin connects one."}
          </p>
        ) : (
          <table className="w-full text-[14px]">
            <thead>
              <tr className="text-left text-[12.5px] text-muted">
                <th className="px-5 py-3 font-semibold">Mailbox</th>
                <th className="px-3 py-3 font-semibold">Status</th>
                <th className="px-3 py-3 font-semibold">First emails, last 24 h</th>
                <th className="px-3 py-3 font-semibold">Last sent</th>
                <th className="px-5 py-3 font-semibold">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {mailboxes.data.map((m) => (
                <tr key={m.id} className="border-t border-line align-top">
                  <td className="px-5 py-3">
                    <div className="font-semibold">{m.email}</div>
                    <div className="text-[12.5px] text-muted">
                      Sends as “{m.displayName}”{m.connectedByName ? ` · connected by ${m.connectedByName}` : ""}
                    </div>
                    {m.lastError && <div className="mt-1 text-[12.5px] text-bad">{m.lastError}</div>}
                    {testWaiting(m) ? (
                      <div role="status" className="mt-1 text-[12.5px] text-amber-700">
                        Test email asked for: it goes out within a minute (not while sending is paused). Look in this
                        mailbox&apos;s inbox.
                      </div>
                    ) : (
                      m.testSentAt && (
                        <div className="mt-1 text-[12.5px] text-muted">
                          Test email sent {when(m.testSentAt)}. If it is in this mailbox&apos;s inbox, sending works.
                        </div>
                      )
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {m.status === "connected" ? (
                      <Badge tone="good">Connected</Badge>
                    ) : (
                      <Badge tone="bad">Reconnect</Badge>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <span className="tabular font-semibold">{m.sent24h}</span> of{" "}
                    {isAdmin ? (
                      <input
                        aria-label={`Daily limit for ${m.email}`}
                        type="number"
                        min={1}
                        max={50}
                        value={limits[m.id] ?? m.dailyLimit}
                        onChange={(e) => setLimits((l) => ({ ...l, [m.id]: Number(e.target.value) }))}
                        onBlur={() => {
                          const v = limits[m.id];
                          if (v && v !== m.dailyLimit) run(() => setLimit(m.id, v));
                        }}
                        className={`${inputCls} inline-block h-8 w-20`}
                      />
                    ) : (
                      m.dailyLimit
                    )}
                    {Math.min(limits[m.id] ?? m.dailyLimit, mailboxes.workspaceLimit) <
                      (limits[m.id] ?? m.dailyLimit) && (
                      <div className="text-[12.5px] text-muted">
                        Capped at {mailboxes.workspaceLimit} by SENDING_DAILY_LIMIT.
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-muted">{when(m.lastSentAt)}</td>
                  <td className="px-5 py-3 text-right">
                    {isAdmin &&
                      (m.status !== "connected" && mailboxes.canConnect ? (
                        <Button
                          size="sm"
                          disabled={pending}
                          onClick={() =>
                            start(async () => {
                              const r = await connect();
                              if (r.url) window.location.assign(r.url);
                              else setError(r.error);
                            })
                          }
                        >
                          Reconnect
                        </Button>
                      ) : confirmRemove === m.id ? (
                        <span className="inline-flex gap-2">
                          <Button size="sm" variant="danger" disabled={pending} onClick={() => run(() => remove(m.id))}>
                            Yes, disconnect
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(null)}>
                            Keep
                          </Button>
                        </span>
                      ) : (
                        <span className="inline-flex gap-2">
                          {m.status === "connected" && (
                            <Button
                              size="sm"
                              disabled={pending || testWaiting(m)}
                              onClick={() => run(() => test(m.id))}
                            >
                              Send a test email
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(m.id)}>
                            Disconnect
                          </Button>
                        </span>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="border-t border-line px-5 py-3 text-[13px] text-muted">
          Emails go out one at a time, a few minutes apart, only in sending hours, and only after the compliance gate
          passes each one. Start at 15 a day or less while sending from xyratek.in.
        </p>
      </Panel>
      {error && (
        <p role="alert" className="text-[13.5px] text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
