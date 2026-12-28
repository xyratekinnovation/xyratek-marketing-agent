import { Badge, PageHeader, Panel, cx } from "@/components/ui";
import { agentRuns } from "@/lib/mock-data";

const AGENTS = [
  {
    name: "Lead Generation",
    job: "Finds D2C brands and contacts that match each ICP",
    budget: 1500,
    spent: 640,
    mode: "Runs nightly",
  },
  {
    name: "Research",
    job: "Reads storefronts and logs signals with sources",
    budget: 400,
    spent: 112,
    mode: "On new leads",
  },
  {
    name: "Qualification",
    job: "Scores fit for each offer and sets the tier",
    budget: 200,
    spent: 38,
    mode: "On researched leads",
  },
  {
    name: "Strategist",
    job: "Chooses offer, angle and channel per brand and segment",
    budget: 300,
    spent: 76,
    mode: "On qualified leads",
  },
  {
    name: "Content",
    job: "Writes emails, LinkedIn notes and proposals",
    budget: 600,
    spent: 241,
    mode: "Suggest only: every draft reviewed",
  },
  {
    name: "Outreach",
    job: "Schedules sends, follow-ups and sorts replies",
    budget: 100,
    spent: 9,
    mode: "Sends approved messages only",
  },
  {
    name: "Performance",
    job: "Weekly review of what works; tunes scoring",
    budget: 200,
    spent: 51,
    mode: "Mondays 9:00",
  },
];

const tone = (s: string) =>
  (s === "Succeeded" ? "good" : s === "Failed" ? "bad" : s === "Running" ? "teal" : "amber") as
    "good" | "bad" | "teal" | "amber";

export default function Agents() {
  return (
    <>
      <PageHeader
        guide="agents"
        title="Agent console"
        description="What each agent is doing, what it costs and when it last failed. Any agent can be paused without stopping the others."
      />
      <div className="mb-6 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {AGENTS.map((a) => {
          const pct = Math.round((a.spent / a.budget) * 100);
          return (
            <div key={a.name} className="rounded-[var(--radius-box)] border border-line bg-panel p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-semibold">{a.name}</h2>
                <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-good">
                  <span className="h-2 w-2 rounded-full bg-good" /> On
                </span>
              </div>
              <p className="mt-1 text-[13px] text-muted">{a.job}</p>
              <div className="mt-3 text-[12.5px] text-muted">
                Today ₹{a.spent} of ₹{a.budget} budget
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-canvas">
                <div
                  className={cx("h-1.5 rounded-full", pct > 80 ? "bg-amber-600" : "bg-teal-600")}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-2.5 text-[12.5px] font-medium text-ink">{a.mode}</div>
            </div>
          );
        })}
      </div>

      <Panel title="Recent runs" pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-[14px]">
            <thead>
              <tr className="text-left text-[12.5px] text-muted">
                <th className="px-5 py-3 font-semibold">Run</th>
                <th className="px-3 py-3 font-semibold">Agent</th>
                <th className="px-3 py-3 font-semibold">Working on</th>
                <th className="px-3 py-3 font-semibold">Status</th>
                <th className="px-3 py-3 font-semibold">Model</th>
                <th className="px-3 py-3 text-right font-semibold">Tokens</th>
                <th className="px-3 py-3 text-right font-semibold">Cost</th>
                <th className="px-5 py-3 font-semibold">Result</th>
              </tr>
            </thead>
            <tbody>
              {agentRuns.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="px-5 py-3 text-muted">
                    {r.id}
                    <div className="text-[12px] text-faint">{r.startedAt.replace("T", " ").slice(5, 16)}</div>
                  </td>
                  <td className="px-3 py-3 font-semibold">{r.agent}</td>
                  <td className="px-3 py-3">{r.target}</td>
                  <td className="px-3 py-3">
                    <Badge tone={tone(r.status)}>{r.status}</Badge>
                  </td>
                  <td className="px-3 py-3 text-muted">{r.model}</td>
                  <td className="tabular px-3 py-3 text-right">{r.tokens ? r.tokens.toLocaleString("en-IN") : "—"}</td>
                  <td className="tabular px-3 py-3 text-right">₹{r.costInr}</td>
                  <td className="px-5 py-3 text-muted">{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
