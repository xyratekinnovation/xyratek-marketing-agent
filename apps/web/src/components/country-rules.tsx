"use client";

import type { Schemas } from "@xyratek/api-client";
import { ShieldCheck, ShieldQuestion } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { can, useAccount } from "@/components/account";
import { Badge, Button, inputCls, Panel } from "@/components/ui";
import type { Country } from "@/lib/types";

type Compliance = Schemas["ComplianceDto"];
type Result = Promise<{ error?: string }>;

/** Settings > Country rules: what the gate enforces per country, and the admin's confirmation for each. */
export function CountryRules({
  compliance,
  confirm,
  withdraw,
}: {
  compliance: Compliance;
  confirm: (country: Country, note: string) => Result;
  withdraw: (country: Country) => Result;
}) {
  const router = useRouter();
  const account = useAccount();
  const isAdmin = can(account?.role, "manage_team");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const run = (country: Country, fn: () => Result) =>
    start(async () => {
      const r = await fn();
      setErrors((e) => ({ ...e, [country]: r.error ?? "" }));
      if (!r.error) {
        setNotes((n) => ({ ...n, [country]: "" }));
        router.refresh();
      }
    });

  return (
    <div className="space-y-5">
      <Panel title="Before every email">
        <p className="text-[14px] leading-relaxed text-muted">
          The compliance gate checks every approved email again just before it is sent: the person may be emailed,
          nothing is on the do-not-contact list, the email says it is from Xyratek and has the opt-out line, the daily
          limit ({compliance.dailyLimit} first emails a day) is not reached, and it is sending hours in the
          person&apos;s country. Nothing is sent to a country until an admin confirms its rules below.
        </p>
        <p className="mt-3 text-[13.5px] font-semibold">
          {compliance.sendingPaused
            ? `All sending is paused${compliance.pausedByName ? ` (by ${compliance.pausedByName})` : ""}. Use the switch at the top of the page to resume.`
            : "Sending is on. The switch at the top of every page pauses it at once."}
        </p>
      </Panel>

      {compliance.countries.map((c) => (
        <Panel
          key={c.country}
          title={
            <span className="inline-flex items-center gap-2">
              {c.confirmed ? (
                <ShieldCheck size={16} className="text-good" aria-hidden />
              ) : (
                <ShieldQuestion size={16} className="text-amber-700" aria-hidden />
              )}
              {c.name}
            </span>
          }
          action={
            c.confirmed ? (
              <Badge tone="good">Confirmed: sending allowed</Badge>
            ) : (
              <Badge tone="amber">Not confirmed: nothing is sent</Badge>
            )
          }
        >
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="text-[14px]">
              <div className="text-[12.5px] font-semibold text-muted">Law</div>
              <p className="mt-0.5">{c.law}</p>
              <div className="mt-3 text-[12.5px] font-semibold text-muted">What the gate enforces</div>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {c.rules.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
            <div className="text-[14px]">
              <div className="text-[12.5px] font-semibold text-muted">Ask in the privacy review</div>
              <p className="mt-0.5 text-amber-700">{c.review}</p>
              {c.confirmed ? (
                <div className="mt-3 rounded-lg border border-line bg-canvas p-3 text-[13.5px]">
                  Confirmed {c.confirmed.byName ? `by ${c.confirmed.byName} ` : ""}on{" "}
                  {new Date(c.confirmed.at).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                  : “{c.confirmed.note}”
                  {isAdmin && (
                    <div className="mt-2">
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={pending}
                        onClick={() => run(c.country, () => withdraw(c.country))}
                      >
                        Withdraw: stop sending to {c.name}
                      </Button>
                    </div>
                  )}
                </div>
              ) : isAdmin ? (
                <div className="mt-3 space-y-2">
                  <label className="block text-[13px]">
                    <span className="font-semibold">Who checked these rules, and what did they say?</span>
                    <input
                      value={notes[c.country] ?? ""}
                      maxLength={500}
                      placeholder="For example: Checked with our lawyer on 10 Jan 2027; fine for company emails"
                      onChange={(e) => setNotes((n) => ({ ...n, [c.country]: e.target.value }))}
                      className={`${inputCls} mt-1`}
                    />
                  </label>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={pending || (notes[c.country] ?? "").trim().length < 10}
                    onClick={() => run(c.country, () => confirm(c.country, notes[c.country]!.trim()))}
                  >
                    Confirm rules for {c.name}
                  </Button>
                </div>
              ) : (
                <p className="mt-3 text-[13px] text-muted">An admin confirms this after the privacy review.</p>
              )}
              {errors[c.country] && (
                <p role="alert" className="mt-2 text-[13px] text-bad">
                  {errors[c.country]}
                </p>
              )}
            </div>
          </div>
        </Panel>
      ))}
      <p className="text-[12.5px] text-faint">
        These are the rules the software applies, not legal advice. Confirm each country with a privacy lawyer.
      </p>
    </div>
  );
}
