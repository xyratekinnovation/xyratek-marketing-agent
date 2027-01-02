import { ShieldAlert, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Panel } from "@/components/ui";
import type { CampaignGate } from "@/lib/campaigns";

/** What the compliance gate says now about the campaign's approved emails, and why. */
export function GateSummary({ gate }: { gate: CampaignGate }) {
  return (
    <Panel
      className="mb-6"
      title={
        <span className="inline-flex items-center gap-2">
          <ShieldCheck size={15} aria-hidden className="text-teal-700" /> Send checks for approved emails
        </span>
      }
      action={
        <Link href="/settings" className="text-[13.5px] font-semibold text-teal-700 hover:underline">
          Country rules
        </Link>
      }
    >
      <div className="flex flex-wrap gap-x-8 gap-y-2 text-[14px]">
        <span>
          <b className="tabular text-good">{gate.pass}</b> ready to send now
        </span>
        <span>
          <b className="tabular text-amber-700">{gate.wait}</b> waiting
        </span>
        <span>
          <b className="tabular text-bad">{gate.block}</b> blocked
        </span>
      </div>
      {gate.reasons.length > 0 && (
        <ul className="mt-4 space-y-1.5 text-[13.5px]">
          {gate.reasons.map((r) => (
            <li key={r.code} className={r.kind === "block" ? "flex gap-2 text-bad" : "flex gap-2 text-amber-700"}>
              <ShieldAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
              <span>
                <b className="tabular">{r.count}</b> {r.kind === "block" ? "blocked" : "waiting"}: {r.words}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-[12.5px] text-faint">
        The gate checks each email again just before it is sent. Blocked emails need fixing or rejecting; waiting ones
        go out by themselves once the reason clears.
      </p>
    </Panel>
  );
}
