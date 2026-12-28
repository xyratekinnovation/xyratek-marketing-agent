"use client";

import { Ban, Download, Search, Upload, UserCheck, UserMinus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { can, useAccount } from "@/components/account";
import { Term } from "@/components/help";
import {
  Badge,
  Button,
  ButtonLink,
  CountryTag,
  cx,
  FitMeter,
  inputCls,
  OfferDot,
  PageHeader,
  Panel,
  StatusPill,
  TierBadge,
} from "@/components/ui";
import { type LeadQuery, leadQueryString, type LeadsData, PAGE_SIZE, sampleLeads } from "@/lib/leads";
import { COUNTRIES, OFFERS, STATUS_LABEL } from "@/lib/mock-data";
import type { Country, LeadStatus, Offer, Tier } from "@/lib/types";

type Action = "assign_to_me" | "unassign" | "do_not_contact";

/** The server actions behind the buttons. Left out in the static preview. */
export interface LeadsEditor {
  act: (leadIds: string[], action: Action) => Promise<{ error?: string }>;
  exportCsv: (query: LeadQuery) => Promise<{ csv?: string; rows?: number; error?: string }>;
}

const ACTION_DONE: Record<Action, string> = {
  assign_to_me: "assigned to you",
  unassign: "unassigned",
  do_not_contact: "marked do not contact. They will never be emailed.",
};

/** The Leads page. Live: the API filters and pages. Sample: the same filters run in the browser. */
export function LeadsView({ data, editor }: { data: LeadsData; editor?: LeadsEditor }) {
  const router = useRouter();
  const account = useAccount();
  const canEdit = Boolean(editor && !data.sample && can(account?.role, "edit_targeting"));
  const [localQuery, setLocalQuery] = useState(data.query);
  const [text, setText] = useState(data.query.q ?? "");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string }>();
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);

  const query = data.sample ? localQuery : data.query;
  const view = data.sample ? sampleLeads(localQuery) : data;
  const rows = view.rows;

  function setQuery(next: Partial<LeadQuery>) {
    const q = { ...query, ...next, offset: next.offset ?? 0 };
    setSelected(new Set());
    if (data.sample) setLocalQuery(q);
    else start(() => router.push(`/leads${leadQueryString(q)}`));
  }

  // Search as you type, a moment after typing stops.
  useEffect(() => {
    if ((query.q ?? "") === text.trim()) return;
    const t = setTimeout(() => setQuery({ q: text.trim() || undefined }), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed text should restart the timer
  }, [text]);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));

  function run(action: Action) {
    if (!editor) return;
    const ids = [...selected];
    setConfirming(false);
    start(async () => {
      const r = await editor.act(ids, action);
      if (r.error) setMessage({ tone: "bad", text: r.error });
      else {
        setMessage({
          tone: "ok",
          text: `${ids.length} ${ids.length === 1 ? "brand" : "brands"} ${ACTION_DONE[action]}`,
        });
        setSelected(new Set());
        router.refresh();
      }
    });
  }

  function exportCsv() {
    if (!editor) return;
    start(async () => {
      const r = await editor.exportCsv(query);
      if (!r.csv) return setMessage({ tone: "bad", text: r.error ?? "Could not export." });
      const url = URL.createObjectURL(new Blob([r.csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage({ tone: "ok", text: `Exported ${r.rows} brands. Contact details are never included.` });
    });
  }

  const sel =
    "h-10 rounded-lg border border-line-strong bg-panel px-3 text-[14px] focus:border-teal-500 focus:outline-none";
  const first = view.total === 0 ? 0 : query.offset + 1;
  const last = Math.min(query.offset + rows.length, view.total);
  const filtered = Boolean(query.country || query.offer || query.tier || query.status || query.q);

  return (
    <>
      <PageHeader
        guide="leads"
        sample={data.sample}
        title="Leads"
        description={
          data.sample
            ? `${view.total} fictional D2C brands. Each bar group shows fit for configurator, 3D website and automation.`
            : `${view.total.toLocaleString("en-IN")} ${filtered ? "brands match these filters" : "brands found so far"}. Each bar group shows fit for configurator, 3D website and automation.`
        }
        actions={
          <>
            {canEdit && (
              <Button onClick={exportCsv} disabled={pending || view.total === 0}>
                <Download size={16} /> Export CSV
              </Button>
            )}
            <ButtonLink href="/import" variant="primary">
              <Upload size={16} /> Import leads
            </ButtonLink>
          </>
        }
      />
      {data.notice && (
        <p role="status" className="mb-5 rounded-lg border border-line bg-canvas px-4 py-3 text-[13.5px] text-muted">
          {data.notice}
        </p>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input
            aria-label="Search leads"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Brand, website, city or category"
            className={cx(inputCls, "pl-9")}
          />
        </div>
        <select
          aria-label="Country"
          className={sel}
          value={query.country ?? "all"}
          onChange={(e) => setQuery({ country: e.target.value === "all" ? undefined : (e.target.value as Country) })}
        >
          <option value="all">All countries</option>
          {(Object.keys(COUNTRIES) as Country[]).map((c) => (
            <option key={c} value={c}>
              {COUNTRIES[c].name}
            </option>
          ))}
        </select>
        <select
          aria-label="Recommended offer"
          className={sel}
          value={query.offer ?? "all"}
          onChange={(e) => setQuery({ offer: e.target.value === "all" ? undefined : (e.target.value as Offer) })}
        >
          <option value="all">Any offer</option>
          {(Object.keys(OFFERS) as Offer[]).map((o) => (
            <option key={o} value={o}>
              {OFFERS[o].label}
            </option>
          ))}
        </select>
        <select
          aria-label="Tier"
          className={sel}
          value={query.tier ?? "all"}
          onChange={(e) => setQuery({ tier: e.target.value === "all" ? undefined : (e.target.value as Tier) })}
        >
          <option value="all">All tiers</option>
          <option value="A">Tier A</option>
          <option value="B">Tier B</option>
          <option value="C">Tier C</option>
        </select>
        <select
          aria-label="Status"
          className={sel}
          value={query.status ?? "all"}
          onChange={(e) => setQuery({ status: e.target.value === "all" ? undefined : (e.target.value as LeadStatus) })}
        >
          <option value="all">Any status</option>
          {(Object.keys(STATUS_LABEL) as LeadStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        {filtered && (
          <Button
            variant="ghost"
            onClick={() => {
              setText("");
              setQuery({ country: undefined, offer: undefined, tier: undefined, status: undefined, q: undefined });
            }}
          >
            Clear filters
          </Button>
        )}
        <select
          aria-label="Sort by"
          className={cx(sel, "ml-auto")}
          value={query.sort}
          onChange={(e) => setQuery({ sort: e.target.value as LeadQuery["sort"] })}
        >
          <option value="fit">Sort: best fit first</option>
          <option value="newest">Sort: newest first</option>
          <option value="name">Sort: name</option>
        </select>
      </div>

      {canEdit && selected.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-teal-900 px-4 py-2.5 text-white">
          <span className="text-[14px] font-semibold">{selected.size} selected</span>
          <span className="flex-1" />
          {confirming ? (
            <>
              <span className="text-[13.5px]">
                Never email {selected.size === 1 ? "this brand" : `these ${selected.size} brands`} again, from any
                mailbox?
              </span>
              <Button size="sm" variant="danger" onClick={() => run("do_not_contact")} disabled={pending}>
                Yes, do not contact
              </Button>
              <Button size="sm" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" onClick={() => run("assign_to_me")} disabled={pending}>
                <UserCheck size={14} /> Assign to me
              </Button>
              <Button size="sm" onClick={() => run("unassign")} disabled={pending}>
                <UserMinus size={14} /> Unassign
              </Button>
              <Button size="sm" variant="danger" onClick={() => setConfirming(true)} disabled={pending}>
                <Ban size={14} /> Do not contact
              </Button>
            </>
          )}
        </div>
      )}
      {message && (
        <div
          role="status"
          className={cx(
            "mb-3 rounded-lg border px-4 py-2.5 text-[14px] font-medium",
            message.tone === "ok" ? "border-teal-100 bg-teal-50 text-teal-700" : "border-bad/30 bg-bad-50 text-bad",
          )}
        >
          {message.text}
        </div>
      )}

      <Panel pad={false} className={cx(pending && "opacity-60 transition-opacity")}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-[14px]">
            <thead>
              <tr className="border-b border-line text-left text-[12.5px] text-muted">
                {canEdit && (
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all on this page"
                      checked={allOn}
                      onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((r) => r.id)))}
                      className="accent-teal-600"
                    />
                  </th>
                )}
                <th className={cx("py-3 font-semibold", canEdit ? "px-2" : "px-4")}>Brand</th>
                <th className="px-3 py-3 font-semibold">Country</th>
                <th className="px-3 py-3 font-semibold">Category</th>
                <th className="px-3 py-3 font-semibold">Store</th>
                <th className="px-3 py-3 font-semibold">
                  <Term k="fitScore">Fit by offer</Term>
                </th>
                <th className="px-3 py-3 font-semibold">Recommended</th>
                <th className="px-3 py-3 font-semibold">
                  <Term k="tier" />
                </th>
                <th className="px-3 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Owner</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr
                  key={c.id}
                  className={cx(
                    "border-b border-line last:border-0 hover:bg-canvas/60",
                    selected.has(c.id) && "bg-teal-50/60",
                  )}
                >
                  {canEdit && (
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${c.name}`}
                        checked={selected.has(c.id)}
                        onChange={() => toggle(c.id)}
                        className="accent-teal-600"
                      />
                    </td>
                  )}
                  <td className={cx("py-3", canEdit ? "px-2" : "px-4")}>
                    <Link
                      href={`/leads/${c.companyId}`}
                      className="font-semibold text-ink hover:text-teal-700 hover:underline"
                    >
                      {c.name}
                    </Link>
                    <div className="flex items-center gap-2 text-[12.5px] text-faint">
                      {c.domain}
                      {c.doNotContact && <Badge tone="bad">Do not contact</Badge>}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <CountryTag country={c.country} />
                  </td>
                  <td className="px-3 py-3 text-muted">{c.category ?? "Not known yet"}</td>
                  <td className="px-3 py-3 text-muted">{c.platform}</td>
                  <td className="px-3 py-3">
                    <FitMeter fit={c.fit} recommended={c.recommended} />
                  </td>
                  <td className="px-3 py-3">
                    {c.recommended ? (
                      <>
                        <OfferDot offer={c.recommended} />
                        <span className="tabular ml-1.5 text-[12.5px] text-faint">{c.fit[c.recommended] ?? "–"}</span>
                      </>
                    ) : (
                      <span className="text-[13px] text-faint">Not scored yet</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {c.tier ? <TierBadge tier={c.tier} /> : <span className="text-faint">–</span>}
                  </td>
                  <td className="px-3 py-3">
                    <StatusPill status={c.status} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted">{c.owner ?? "Unassigned"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <div className="px-5 py-12 text-center text-[14px] text-muted">
              {filtered
                ? "No brands match these filters. Clear a filter to see more."
                : "No brands yet. Import a file, or wait for the nightly discovery run once it is switched on."}
            </div>
          )}
        </div>
        {view.total > PAGE_SIZE && !data.sample && (
          <div className="flex items-center justify-between border-t border-line px-5 py-3 text-[13.5px] text-muted">
            <span>
              Showing {first}–{last} of {view.total.toLocaleString("en-IN")}
            </span>
            <span className="flex gap-2">
              <Button
                size="sm"
                disabled={query.offset === 0 || pending}
                onClick={() => setQuery({ ...query, offset: Math.max(0, query.offset - PAGE_SIZE) })}
              >
                Previous
              </Button>
              <Button
                size="sm"
                disabled={last >= view.total || pending}
                onClick={() => setQuery({ ...query, offset: query.offset + PAGE_SIZE })}
              >
                Next
              </Button>
            </span>
          </div>
        )}
      </Panel>
    </>
  );
}
