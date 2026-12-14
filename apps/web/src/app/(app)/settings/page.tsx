"use client";

import { useState } from "react";
import { Badge, Button, Field, PageHeader, Panel, cx, inputCls } from "@/components/ui";
import { countryRules, mailboxes } from "@/lib/mock-data";

const TABS = ["Team and roles", "Mailboxes", "Country rules", "Do-not-contact list", "Budgets", "Audit log"] as const;
type Tab = (typeof TABS)[number];

const TEAM = [
  { name: "Priya S.", email: "priya@xyratek.example", role: "Admin", twoFA: true },
  { name: "Karthik R.", email: "karthik@xyratek.example", role: "Growth manager", twoFA: true },
  { name: "Divya M.", email: "divya@xyratek.example", role: "Reviewer", twoFA: true },
  { name: "Arun K.", email: "arun@xyratek.example", role: "Viewer", twoFA: false },
];
const SUPPRESSED = [
  { value: "amelia@wrenandwool.example", reason: "Replied: opt-out", added: "2026-12-08" },
  { value: "nooratelier.example", reason: "Whole domain: asked not to be contacted", added: "2026-12-02" },
  { value: "harry@greenwichdial.example", reason: "Hard bounce", added: "2026-11-29" },
];
const AUDIT = [
  ["2026-12-10 18:47", "Priya S.", "Approved draft dr_3 for Kora Living"],
  ["2026-12-10 18:31", "Content agent", "Created draft dr_12 for Lumen Loft"],
  ["2026-12-10 17:05", "Karthik R.", "Changed daily cap for Automation campaign from 60 to 80"],
  ["2026-12-10 15:00", "Outreach agent", "Sent 58 approved emails across 4 mailboxes"],
  ["2026-12-09 11:12", "Priya S.", "Exported 120 leads to CSV"],
  ["2026-12-08 09:40", "System", "Added amelia@wrenandwool.example to do-not-contact list after opt-out reply"],
];

export default function Settings() {
  const [tab, setTab] = useState<Tab>("Team and roles");
  return (
    <>
      <PageHeader
        title="Settings"
        description="Who can do what, where email is sent from, and the rules every message must pass."
      />
      <div className="mb-5 flex flex-wrap gap-1 border-b border-line">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cx(
              "-mb-px border-b-2 px-3 py-2.5 text-[14px] font-semibold",
              tab === t ? "border-teal-600 text-ink" : "border-transparent text-muted hover:text-ink",
            )}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "Team and roles" && (
        <Panel
          pad={false}
          title="Team"
          action={
            <Button size="sm" variant="primary">
              Invite person
            </Button>
          }
        >
          <table className="w-full text-[14px]">
            <tbody>
              {TEAM.map((p) => (
                <tr key={p.email} className="border-t border-line first:border-t-0">
                  <td className="px-5 py-3 font-semibold">{p.name}</td>
                  <td className="px-3 py-3 text-muted">{p.email}</td>
                  <td className="px-3 py-3">
                    <select
                      defaultValue={p.role}
                      aria-label={`Role for ${p.name}`}
                      className="h-9 rounded-lg border border-line-strong px-2 text-[13.5px]"
                    >
                      <option>Admin</option>
                      <option>Growth manager</option>
                      <option>Reviewer</option>
                      <option>Viewer</option>
                    </select>
                  </td>
                  <td className="px-5 py-3">
                    {p.twoFA ? (
                      <Badge tone="good">2FA on</Badge>
                    ) : (
                      <Badge tone="bad">2FA required at next sign-in</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-5 py-3 text-[13px] text-muted">
            Reviewers can approve drafts but cannot change campaigns, budgets or rules. Viewers see masked emails and
            phone numbers.
          </p>
        </Panel>
      )}

      {tab === "Mailboxes" && (
        <Panel
          pad={false}
          title="Sending mailboxes"
          action={
            <Button size="sm" variant="primary">
              Connect mailbox
            </Button>
          }
        >
          <table className="w-full text-[14px]">
            <thead>
              <tr className="text-left text-[12.5px] text-muted">
                <th className="px-5 py-3 font-semibold">Mailbox</th>
                <th className="px-3 py-3 font-semibold">Daily cap</th>
                <th className="px-3 py-3 font-semibold">Warm-up</th>
                <th className="px-5 py-3 font-semibold">DNS</th>
              </tr>
            </thead>
            <tbody>
              {mailboxes.map((m) => (
                <tr key={m.address} className="border-t border-line">
                  <td className="px-5 py-3 font-medium">{m.address}</td>
                  <td className="tabular px-3 py-3">{m.dailyCap}</td>
                  <td className="px-3 py-3 text-muted">{m.warmup}</td>
                  <td className="px-5 py-3">
                    <Badge tone="good">SPF, DKIM, DMARC pass</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-5 py-3 text-[13px] text-muted">
            Cold email never goes out from xyratek.com. A mailbox pauses itself if spam complaints pass 0.10% in a day.
          </p>
        </Panel>
      )}

      {tab === "Country rules" && (
        <Panel pad={false} title="Rules the compliance gate applies before every send">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-[14px]">
              <thead>
                <tr className="text-left text-[12.5px] text-muted">
                  <th className="px-5 py-3 font-semibold">Country</th>
                  <th className="px-3 py-3 font-semibold">Law</th>
                  <th className="px-3 py-3 font-semibold">Basis</th>
                  <th className="px-3 py-3 font-semibold">Cold email</th>
                  <th className="px-5 py-3 font-semibold">WhatsApp</th>
                </tr>
              </thead>
              <tbody>
                {countryRules.map((r) => (
                  <tr key={r.country} className="border-t border-line align-top">
                    <td className="px-5 py-3 font-semibold">{r.country}</td>
                    <td className="px-3 py-3">{r.law}</td>
                    <td className="px-3 py-3 text-muted">{r.basis}</td>
                    <td className="px-3 py-3">{r.email}</td>
                    <td className="px-5 py-3">{r.whatsapp}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line px-5 py-3 text-[13px] text-amber-700">
            To be confirmed by a privacy lawyer before the first campaign in each country.
          </p>
        </Panel>
      )}

      {tab === "Do-not-contact list" && (
        <Panel
          pad={false}
          title={`${SUPPRESSED.length} entries`}
          action={<Button size="sm">Add email or domain</Button>}
        >
          <table className="w-full text-[14px]">
            <tbody>
              {SUPPRESSED.map((s) => (
                <tr key={s.value} className="border-t border-line first:border-t-0">
                  <td className="px-5 py-3 font-medium">{s.value}</td>
                  <td className="px-3 py-3 text-muted">{s.reason}</td>
                  <td className="px-5 py-3 text-right text-muted">{s.added}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-5 py-3 text-[13px] text-muted">
            Checked before every send, across every campaign and mailbox. Opt-outs are added within minutes.
          </p>
        </Panel>
      )}

      {tab === "Budgets" && (
        <Panel title="Spending limits">
          <div className="grid max-w-2xl gap-5 sm:grid-cols-2">
            <Field label="AI spend per day" hint="All agents pause when reached.">
              <input defaultValue="₹3,000" className={inputCls} />
            </Field>
            <Field label="AI spend per lead" hint="Research stops early for a lead that hits this.">
              <input defaultValue="₹12" className={inputCls} />
            </Field>
            <Field label="Data credits per month">
              <input defaultValue="5,000 credits" className={inputCls} />
            </Field>
            <Field label="Alert me at">
              <input defaultValue="80% of any limit" className={inputCls} />
            </Field>
          </div>
          <Button variant="primary" className="mt-5">
            Save limits
          </Button>
        </Panel>
      )}

      {tab === "Audit log" && (
        <Panel pad={false} title="Every change and every send, newest first">
          <table className="w-full text-[14px]">
            <tbody>
              {AUDIT.map(([t, who, what]) => (
                <tr key={t + what} className="border-t border-line first:border-t-0">
                  <td className="whitespace-nowrap px-5 py-3 text-muted">{t}</td>
                  <td className="px-3 py-3 font-semibold">{who}</td>
                  <td className="px-5 py-3">{what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}
