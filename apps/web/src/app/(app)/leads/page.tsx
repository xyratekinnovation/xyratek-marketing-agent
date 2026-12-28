"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Search, Download, Upload } from "lucide-react";
import {
  Button,
  ButtonLink,
  CountryTag,
  FitMeter,
  OfferDot,
  PageHeader,
  Panel,
  StatusPill,
  TierBadge,
  cx,
  inputCls,
} from "@/components/ui";
import { COUNTRIES, OFFERS, STATUS_LABEL, companies } from "@/lib/mock-data";
import type { Country, LeadStatus, Offer, Tier } from "@/lib/types";
import { Term } from "@/components/help";

type SortKey = "fit" | "name" | "added";

export default function Leads() {
  const [q, setQ] = useState("");
  const [country, setCountry] = useState<Country | "all">("all");
  const [offer, setOffer] = useState<Offer | "all">("all");
  const [tier, setTier] = useState<Tier | "all">("all");
  const [status, setStatus] = useState<LeadStatus | "all">("all");
  const [sort, setSort] = useState<SortKey>("fit");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);

  const rows = useMemo(() => {
    const r = companies.filter(
      (c) =>
        (country === "all" || c.country === country) &&
        (offer === "all" || c.recommended === offer) &&
        (tier === "all" || c.tier === tier) &&
        (status === "all" || c.status === status) &&
        (q === "" || (c.name + c.category + c.city + c.domain).toLowerCase().includes(q.toLowerCase())),
    );
    return [...r].sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "added"
          ? b.addedOn.localeCompare(a.addedOn)
          : b.fit[b.recommended] - a.fit[a.recommended],
    );
  }, [q, country, offer, tier, status, sort]);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const bulk = (msg: string) => {
    setNotice(`${selected.size} brands: ${msg}`);
    setSelected(new Set());
    setTimeout(() => setNotice(null), 2800);
  };

  const sel =
    "h-10 rounded-lg border border-line-strong bg-panel px-3 text-[14px] focus:border-teal-500 focus:outline-none";

  return (
    <>
      <PageHeader
        guide="leads"
        title="Leads"
        description={`${companies.length} D2C brands in the sample. Each bar group shows fit for configurator, 3D website and automation.`}
        actions={
          <>
            <Button>
              <Download size={16} /> Export CSV
            </Button>
            <ButtonLink href="/import" variant="primary">
              <Upload size={16} /> Import leads
            </ButtonLink>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input
            aria-label="Search leads"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Brand, city or category"
            className={cx(inputCls, "pl-9")}
          />
        </div>
        <select
          aria-label="Country"
          className={sel}
          value={country}
          onChange={(e) => setCountry(e.target.value as Country | "all")}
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
          value={offer}
          onChange={(e) => setOffer(e.target.value as Offer | "all")}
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
          value={tier}
          onChange={(e) => setTier(e.target.value as Tier | "all")}
        >
          <option value="all">All tiers</option>
          <option value="A">Tier A</option>
          <option value="B">Tier B</option>
          <option value="C">Tier C</option>
        </select>
        <select
          aria-label="Status"
          className={sel}
          value={status}
          onChange={(e) => setStatus(e.target.value as LeadStatus | "all")}
        >
          <option value="all">Any status</option>
          {(Object.keys(STATUS_LABEL) as LeadStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <select
          aria-label="Sort by"
          className={cx(sel, "ml-auto")}
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
        >
          <option value="fit">Sort: best fit first</option>
          <option value="added">Sort: newest first</option>
          <option value="name">Sort: name</option>
        </select>
      </div>

      {selected.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-teal-900 px-4 py-2.5 text-white">
          <span className="text-[14px] font-semibold">{selected.size} selected</span>
          <span className="flex-1" />
          <Button size="sm" onClick={() => bulk("research queued")}>
            Research again
          </Button>
          <Button size="sm" onClick={() => bulk("added to campaign")}>
            Add to campaign
          </Button>
          <Button size="sm" onClick={() => bulk("assigned to you")}>
            Assign to me
          </Button>
          <Button size="sm" variant="danger" onClick={() => bulk("added to suppression list")}>
            Do not contact
          </Button>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="mb-3 rounded-lg border border-teal-100 bg-teal-50 px-4 py-2.5 text-[14px] font-medium text-teal-700"
        >
          {notice}
        </div>
      )}

      <Panel pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-[14px]">
            <thead>
              <tr className="border-b border-line text-left text-[12.5px] text-muted">
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={allOn}
                    onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((r) => r.id)))}
                    className="accent-teal-600"
                  />
                </th>
                <th className="px-2 py-3 font-semibold">Brand</th>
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
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Select ${c.name}`}
                      checked={selected.has(c.id)}
                      onChange={() => toggle(c.id)}
                      className="accent-teal-600"
                    />
                  </td>
                  <td className="px-2 py-3">
                    <Link
                      href={`/leads/${c.id}`}
                      className="font-semibold text-ink hover:text-teal-700 hover:underline"
                    >
                      {c.name}
                    </Link>
                    <div className="text-[12.5px] text-faint">{c.domain}</div>
                  </td>
                  <td className="px-3 py-3">
                    <CountryTag country={c.country} />
                  </td>
                  <td className="px-3 py-3 text-muted">{c.category}</td>
                  <td className="px-3 py-3 text-muted">{c.platform}</td>
                  <td className="px-3 py-3">
                    <FitMeter fit={c.fit} recommended={c.recommended} />
                  </td>
                  <td className="px-3 py-3">
                    <OfferDot offer={c.recommended} />
                    <span className="tabular ml-1.5 text-[12.5px] text-faint">{c.fit[c.recommended]}</span>
                  </td>
                  <td className="px-3 py-3">
                    <TierBadge tier={c.tier} />
                  </td>
                  <td className="px-3 py-3">
                    <StatusPill status={c.status} />
                  </td>
                  <td className="px-4 py-3 text-muted">{c.owner}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <div className="px-5 py-12 text-center text-[14px] text-muted">
              No brands match these filters. Clear a filter to see more.
            </div>
          )}
        </div>
      </Panel>
    </>
  );
}
