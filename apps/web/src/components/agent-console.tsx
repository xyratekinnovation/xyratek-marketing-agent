"use client";

import { describeRole, MODEL_INFO } from "@xyratek/ai/catalog";
import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { Badge, Button, cx, PageHeader, Panel } from "@/components/ui";
import { AGENTS, type AgentKey, type ConsoleData, type RunsQuery, runsQueryString, sampleConsole } from "@/lib/agents";

const ago = (iso: string | null) => {
  if (!iso) return "never";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
};
const usd = (n: number) => `$${n.toFixed(n > 0 && n < 0.01 ? 4 : 2)}`;
const modelName = (m: string | null) => {
  if (!m) return "–";
  const ai = m.split("+")[1] ?? (m.startsWith("rules") ? null : m);
  return ai ? (MODEL_INFO[ai]?.name ?? ai) + (m.startsWith("rules") ? " (within the rules)" : "") : "Rules only";
};

/** The Agent console: what each agent did, what went wrong, and this month's AI spend. */
export function AgentConsole({ data }: { data: ConsoleData }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [local, setLocal] = useState(data.query);
  // Filters show the new choice at once, while the page loads.
  const [shown, setShown] = useOptimistic(data.query);
  const query = data.sample ? local : shown;
  const view = data.sample ? sampleConsole(local) : data;

  const go = (q: RunsQuery) => {
    if (data.sample) setLocal(q);
    else
      start(() => {
        setShown(q);
        router.push(`/agents${runsQueryString(q)}`);
      });
  };

  const s = view.spend;
  const pct = s.budgetUsd > 0 ? Math.min(100, Math.round((s.monthUsd / s.budgetUsd) * 100)) : 0;

  return (
    <>
      <PageHeader
        guide="agents"
        sample={data.sample}
        title="Agent console"
        description="What each agent did, what went wrong and what AI has cost this month. Agents never send anything themselves."
      />
      {data.notice && (
        <p role="status" className="mb-5 rounded-lg border border-line bg-canvas px-4 py-3 text-[13.5px] text-muted">
          {data.notice}
        </p>
      )}

      <div className="mb-6 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {AGENTS.filter((a) => a.key).map((a) => {
          const sum = view.agents.find((x) => x.agent === a.key);
          const model = a.role ? describeRole(a.role)[0]!.name : null;
          return (
            <div key={a.name} className="rounded-[var(--radius-box)] border border-line bg-panel p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold">{a.name}</h2>
                {sum && sum.problems7d > 0 ? (
                  <Badge tone="amber">{sum.problems7d} to look at</Badge>
                ) : (
                  <Badge tone="good">No problems</Badge>
                )}
              </div>
              <p className="mt-1 text-[13px] text-muted">{a.job}</p>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-[12.5px]">
                <div>
                  <dt className="text-muted">Last run</dt>
                  <dd className="font-semibold">{ago(sum?.lastRunAt ?? null)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Last 24 h</dt>
                  <dd className="tabular font-semibold">{sum?.runs24h ?? 0}</dd>
                </div>
                <div>
                  <dt className="text-muted">Last 7 days</dt>
                  <dd className="tabular font-semibold">{sum?.runs7d ?? 0}</dd>
                </div>
              </dl>
              {sum?.lastProblem && (
                <p className="mt-2.5 flex gap-1.5 text-[12.5px] text-amber-700">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden /> Latest: {sum.lastProblem}
                </p>
              )}
              <p className="mt-2.5 text-[12.5px] text-muted">
                <Clock size={12} className="mr-1 inline" aria-hidden />
                {a.when}. {model ? `AI: ${model}.` : "No AI: fixed rules."}
              </p>
            </div>
          );
        })}
      </div>

      <div className="mb-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Panel title="AI spend this month">
          <div className="flex items-baseline justify-between">
            <span className="tabular text-[24px] font-bold">{usd(s.monthUsd)}</span>
            <span className="text-[13px] text-muted">of {usd(s.budgetUsd)} limit</span>
          </div>
          <div className="mt-2 h-2 rounded-full bg-canvas">
            <div
              className={cx("h-2 rounded-full", pct > 80 ? "bg-amber-600" : "bg-teal-600")}
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-3 text-[13px] text-muted">
            {s.calls} AI {s.calls === 1 ? "call" : "calls"} this month; {s.freeCalls} free
            {s.refused > 0
              ? `; ${s.refused} refused (no key, limit reached, or personal data kept from a free model)`
              : ""}
            . At the limit, AI calls stop until the 1st and scoring falls back to the rules.
          </p>
          {s.byModel.length > 0 && (
            <ul className="mt-3 divide-y divide-line text-[13.5px]">
              {s.byModel.map((m) => (
                <li key={m.model} className="flex justify-between py-1.5">
                  <span>{MODEL_INFO[m.model]?.name ?? m.model}</span>
                  <span className="tabular text-muted">
                    {m.calls} calls · {usd(m.costUsd)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Coming next">
          <ul className="space-y-2.5 text-[13.5px]">
            {AGENTS.filter((a) => !a.key).map((a) => (
              <li key={a.name} className="flex gap-3">
                <span className="w-[86px] shrink-0 font-semibold text-muted">{a.name}</span>
                <span className="text-muted">
                  {a.job} <span className="text-faint">({a.plannedIn})</span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel
        title="Recent runs"
        pad={false}
        action={
          <span className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Agent"
              value={query.agent ?? "all"}
              onChange={(e) =>
                go({
                  ...query,
                  before: undefined,
                  agent: e.target.value === "all" ? undefined : (e.target.value as AgentKey),
                })
              }
              className="h-8 rounded-lg border border-line-strong bg-panel px-2 text-[13px]"
            >
              <option value="all">All agents</option>
              {AGENTS.filter((a) => a.key).map((a) => (
                <option key={a.key} value={a.key!}>
                  {a.name}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-[13px]">
              <input
                type="checkbox"
                checked={Boolean(query.problems)}
                onChange={(e) => go({ ...query, before: undefined, problems: e.target.checked || undefined })}
                className="accent-teal-600"
              />
              Only problems
            </label>
          </span>
        }
      >
        <div className={cx("overflow-x-auto", pending && "opacity-60")}>
          <table className="w-full min-w-[760px] text-[14px]">
            <thead>
              <tr className="text-left text-[12.5px] text-muted">
                <th className="px-5 py-3 font-semibold">When</th>
                <th className="px-3 py-3 font-semibold">Agent</th>
                <th className="px-3 py-3 font-semibold">Brand or campaign</th>
                <th className="px-3 py-3 font-semibold">What happened</th>
                <th className="px-5 py-3 font-semibold">AI</th>
              </tr>
            </thead>
            <tbody>
              {view.runs.map((r) => (
                <tr key={r.id} className="border-t border-line align-top">
                  <td className="whitespace-nowrap px-5 py-3 text-muted">{r.at.replace("T", " ").slice(0, 16)}</td>
                  <td className="px-3 py-3 font-semibold">{AGENTS.find((a) => a.key === r.agent)?.name ?? r.agent}</td>
                  <td className="px-3 py-3">
                    {r.companyId || r.campaignId ? (
                      <Link
                        href={r.companyId ? `/leads/${r.companyId}` : `/campaigns/${r.campaignId}`}
                        className="hover:text-teal-700 hover:underline"
                      >
                        {r.brand}
                      </Link>
                    ) : (
                      (r.brand ?? "–")
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <span className={cx("inline-flex gap-1.5", r.problem ? "text-amber-700" : "")}>
                      {r.problem ? (
                        <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
                      ) : (
                        <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-good" aria-hidden />
                      )}
                      {r.result}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-muted">{modelName(r.model)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {view.runs.length === 0 && (
            <p className="px-5 py-10 text-center text-[14px] text-muted">
              {query.problems
                ? "No problems. Nothing needs a look."
                : "No runs yet. Import brands and the crawler starts within minutes."}
            </p>
          )}
        </div>
        {(view.next || query.before) && !data.sample && (
          <div className="flex justify-between border-t border-line px-5 py-3">
            <Button size="sm" disabled={!query.before || pending} onClick={() => go({ ...query, before: undefined })}>
              Newest
            </Button>
            <Button
              size="sm"
              disabled={!view.next || pending}
              onClick={() => go({ ...query, before: view.next ?? undefined })}
            >
              Older
            </Button>
          </div>
        )}
      </Panel>
    </>
  );
}
