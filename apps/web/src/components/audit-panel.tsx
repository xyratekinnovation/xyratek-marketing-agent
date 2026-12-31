"use client";

import Link from "next/link";
import { Panel } from "@/components/ui";
import type { AuditEntry } from "@/lib/agents";

/** Settings, Audit log: every recorded change, export, import and agent run, newest first. */
export function AuditPanel({
  state,
}: {
  state: { state: "ok"; entries: AuditEntry[]; next: string | null } | { state: "error"; message: string };
}) {
  if (state.state === "error") {
    return (
      <Panel title="Audit log">
        <p className="text-[14px] text-muted">{state.message}</p>
      </Panel>
    );
  }
  return (
    <Panel pad={false} title="Every change, export and agent run, newest first">
      <p className="px-5 pt-3 text-[13px] text-muted">
        This record cannot be edited or deleted by anyone. It keeps who did what and when, never message text or
        anyone&apos;s details. The latest 100 entries are shown.
      </p>
      <table className="mt-2 w-full text-[14px]">
        <tbody>
          {state.entries.map((e) => (
            <tr key={e.id} className="border-t border-line">
              <td className="whitespace-nowrap px-5 py-3 text-muted">{e.at.replace("T", " ").slice(0, 16)}</td>
              <td className="px-3 py-3 font-semibold">{e.actor}</td>
              <td className="px-5 py-3">
                {e.what}
                {e.brand &&
                  (e.companyId || e.campaignId ? (
                    <>
                      {" "}
                      ·{" "}
                      <Link
                        href={e.companyId ? `/leads/${e.companyId}` : `/campaigns/${e.campaignId}`}
                        className="text-teal-700 hover:underline"
                      >
                        {e.brand}
                      </Link>
                    </>
                  ) : (
                    ` · ${e.brand}`
                  ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {state.entries.length === 0 && (
        <p className="px-5 py-8 text-center text-[14px] text-muted">Nothing recorded yet.</p>
      )}
    </Panel>
  );
}
