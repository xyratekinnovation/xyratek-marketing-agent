"use client";

import { describeRole } from "@xyratek/ai/catalog";
import { Lock, ShieldCheck, Siren } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ROLE_LABELS, useAccount } from "@/components/account";
import { AiTaskRow } from "@/components/help";
import { inputCls, PageHeader, Panel } from "@/components/ui";
import { GLOSSARY } from "@/lib/glossary";
import { GUIDES, type GuideKey } from "@/lib/guides";
import { EMERGENCIES, ROUTINES } from "@/lib/handbook";

const PAGE_HREF: Partial<Record<GuideKey, string>> = {
  dashboard: "/",
  review: "/review",
  inbox: "/inbox",
  leads: "/leads",
  company: "/leads",
  pipeline: "/pipeline",
  campaigns: "/campaigns",
  newCampaign: "/campaigns/new",
  content: "/content",
  analytics: "/analytics",
  agents: "/agents",
  services: "/services",
  import: "/import",
  settings: "/settings",
};

/** /help: routines by role, emergencies, and every AI job in the system on one page. */
export function HandbookView() {
  const account = useAccount();
  const mine = ROUTINES.filter((r) => r.role === account?.role);
  const others = ROUTINES.filter((r) => r.role !== account?.role);
  const pages = (Object.keys(PAGE_HREF) as GuideKey[]).map((k) => ({ key: k, guide: GUIDES[k], href: PAGE_HREF[k]! }));
  const models = useMemo(
    () =>
      (["bulk", "fast", "smart"] as const)
        .flatMap((role) => describeRole(role))
        .filter((m, i, all) => all.findIndex((x) => x.model === m.model) === i),
    [],
  );

  return (
    <>
      <PageHeader
        title="Team handbook"
        description="How we work: a routine for each role, what to do when something goes wrong, and which AI does what."
      />

      <Panel title="If something goes wrong" className="mb-6">
        <div className="grid gap-5 md:grid-cols-2">
          {EMERGENCIES.map((e) => (
            <div key={e.if}>
              <h3 className="flex gap-2 text-[14px] font-semibold">
                <Siren size={16} className="mt-0.5 shrink-0 text-bad" aria-hidden /> {e.if}
              </h3>
              <ol className="mt-2 list-decimal space-y-1 pl-6 text-[13.5px]">
                {e.then.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </Panel>

      <h2 className="mb-3 text-[18px] font-bold">Routines</h2>
      <div className="mb-8 grid gap-5 lg:grid-cols-2">
        {[...mine, ...others].map((r) => (
          <Panel
            key={r.title}
            title={r.title}
            action={
              r.role === account?.role ? (
                <span className="text-[12.5px] font-semibold text-teal-700">Your role</span>
              ) : undefined
            }
          >
            <p className="-mt-1 mb-3 text-[13px] text-muted">{r.when}</p>
            <ol className="space-y-2 text-[14px]">
              {r.steps.map((s, i) => (
                <li key={s.text} className="flex gap-3">
                  <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-600 text-[11.5px] font-bold text-white">
                    {i + 1}
                  </span>
                  <span>
                    {s.text}{" "}
                    {s.page && (
                      <Link href={s.page} className="font-semibold text-teal-700 hover:underline">
                        Open
                      </Link>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
        ))}
      </div>

      <h2 className="mb-1 text-[18px] font-bold">Which AI does what</h2>
      <p className="mb-4 max-w-3xl text-[14px] text-muted">
        Every AI job goes through one gateway that enforces a monthly budget and these data rules. The models below come
        from the gateway&apos;s own settings, so this page changes when they do.
      </p>
      <Panel title="The models" className="mb-5">
        <ul className="grid gap-4 md:grid-cols-3">
          {models.map((m) => (
            <li key={m.model} className="text-[13.5px]">
              <div className="font-semibold">{m.name}</div>
              <div className="text-muted">{m.maker}</div>
              <p className="mt-1">{m.note}</p>
              <p className="mt-1 flex items-center gap-1 text-[12.5px] text-muted">
                {m.personalDataAllowed ? <Lock size={12} aria-hidden /> : <ShieldCheck size={12} aria-hidden />}
                {m.personalDataAllowed ? "May see names and job titles" : "Public information only"}
              </p>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel pad={false} title="AI on each page">
        <table className="w-full text-left">
          <thead className="border-b border-line text-[12.5px] text-muted">
            <tr>
              <th className="w-[200px] px-5 py-2.5 font-semibold">Page</th>
              <th className="px-5 py-2.5 font-semibold">What the AI does, and which model</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line align-top">
            {pages.map(({ key, guide, href }) => (
              <tr key={key}>
                <td className="px-5 py-3 text-[14px] font-semibold">
                  <Link href={href} className="hover:text-teal-700 hover:underline">
                    {guide.title}
                  </Link>
                </td>
                <td className="px-5 py-3">
                  {guide.ai.length ? (
                    <ul className="space-y-3">
                      {guide.ai.map((t) => (
                        <AiTaskRow key={t.task} task={t} compact />
                      ))}
                    </ul>
                  ) : (
                    <span className="text-[13.5px] text-muted">{guide.noAi ?? "No AI."}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      <p className="mt-4 text-[13px] text-muted">
        Roles: {Object.values(ROLE_LABELS).join(", ")}. See the{" "}
        <Link href="/help/glossary" className="font-semibold text-teal-700 hover:underline">
          Glossary
        </Link>{" "}
        for what each can do.
      </p>
    </>
  );
}

/** /help/glossary: every term, searchable. */
export function GlossaryView() {
  const [q, setQ] = useState("");
  const entries = Object.entries(GLOSSARY)
    .map(([key, e]) => ({ key, ...e }))
    .sort((a, b) => a.term.localeCompare(b.term))
    .filter((e) => {
      const s = q.trim().toLowerCase();
      return !s || [e.term, e.meaning, ...(e.also ?? [])].some((x) => x.toLowerCase().includes(s));
    });

  return (
    <>
      <PageHeader title="Glossary" description="The words used in this dashboard, in plain English." />
      <label className="mb-5 block max-w-md">
        <span className="sr-only">Search the glossary</span>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search, for example bounce or ICP"
          className={inputCls}
        />
      </label>
      <Panel pad={false}>
        {entries.length === 0 ? (
          <p className="p-5 text-[14px] text-muted">No word matches “{q}”. Ask the admin to add it.</p>
        ) : (
          <dl className="divide-y divide-line">
            {entries.map((e) => (
              <div key={e.key} id={e.key} className="grid gap-1 px-5 py-3.5 md:grid-cols-[240px_1fr] md:gap-6">
                <dt className="text-[14.5px] font-semibold">
                  {e.term}
                  {e.also && (
                    <span className="block text-[12.5px] font-normal text-muted">Also: {e.also.join(", ")}</span>
                  )}
                </dt>
                <dd className="text-[14px]">{e.meaning}</dd>
              </div>
            ))}
          </dl>
        )}
      </Panel>
    </>
  );
}
