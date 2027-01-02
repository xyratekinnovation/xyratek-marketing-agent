// The agents, in words, and the shapes the Agent console and the audit log need. Sample versions for the
// preview and for when the API is down.
import type { Schemas } from "@xyratek/api-client";
import type { ModelRole } from "@xyratek/ai/catalog";
import { agentRuns } from "@/lib/mock-data";

export type AgentKey = "crawler" | "research" | "scoring" | "strategist" | "drafting" | "sending" | "replies";

export interface AgentInfo {
  key: AgentKey | null;
  name: string;
  job: string;
  when: string;
  /** The AI role it uses, or null for fixed rules. */
  role: ModelRole | null;
  /** Not built yet: the PR that builds it. */
  plannedIn?: string;
}

export const AGENTS: AgentInfo[] = [
  {
    key: "crawler",
    name: "Crawler",
    job: "Reads each brand's public website: store platform, products, prices, marketplaces, WhatsApp, COD, 3D viewers.",
    when: "New brands within minutes; every brand again each month",
    role: null,
  },
  {
    key: "research",
    name: "Research agent",
    job: "Reads a brand's home, about and product pages and writes a short summary with cited findings.",
    when: "After each successful website check",
    role: "bulk",
  },
  {
    key: "scoring",
    name: "Scoring",
    job: "Scores fit for each offer, 0 to 100 with reasons, inside the ideal customer rules; sets the tier.",
    when: "After research, and after any change to Services and ICPs",
    role: "bulk",
  },
  {
    key: "strategist",
    name: "Strategist",
    job: "Suggests a sequence, a one-line angle for each top brand, and warnings for a draft campaign.",
    when: "Within a minute of creating a campaign, refreshing its audience or asking again",
    role: "bulk",
  },
  {
    key: "drafting",
    name: "Drafting agent",
    job: "Writes first emails from each brand's findings; names are filled in by code, never by AI.",
    when: "Every 2 minutes for campaigns where someone pressed Write first emails",
    role: "bulk",
  },
  {
    key: "sending",
    name: "Sender",
    job: "Sends approved emails from the connected mailbox, one at a time, after the compliance gate passes each one.",
    when: "Every minute, in sending hours, a few minutes apart",
    role: null,
  },
  {
    key: "replies",
    name: "Reply reader",
    job: "Reads replies in our threads. Fixed rules handle bounces, out-of-office answers and opt-outs; people sort the rest.",
    when: "Every 5 minutes",
    role: null,
  },

  {
    key: null,
    name: "Replies",
    job: "Catches opt-outs and bounces; people sort the other replies.",
    when: "",
    role: null,
    plannedIn: "PR 24",
  },
];

export type AgentSummary = Schemas["AgentSummaryDto"];
export type Spend = Schemas["SpendDto"];
export type Run = Schemas["RunDto"];
export type AuditEntry = Schemas["AuditEntryDto"];

export interface RunsQuery {
  agent?: AgentKey;
  problems?: boolean;
  before?: string;
}

export interface ConsoleData {
  agents: AgentSummary[];
  spend: Spend;
  runs: Run[];
  next: string | null;
  query: RunsQuery;
  notice?: string;
  sample?: boolean;
}

const SAMPLE_AGENT: Record<string, AgentKey | undefined> = {
  "Lead Generation": "crawler",
  Research: "research",
  Qualification: "scoring",
  Strategist: "strategist",
  Drafting: "drafting",
};

export function sampleConsole(query: RunsQuery, notice?: string): ConsoleData {
  const runs: Run[] = agentRuns
    .filter((r) => SAMPLE_AGENT[r.agent])
    .map((r) => ({
      id: r.id,
      at: r.startedAt,
      agent: SAMPLE_AGENT[r.agent]!,
      brand: r.target,
      companyId: null,
      campaignId: null,
      result: r.note,
      problem: r.status === "Failed",
      model: r.model,
    }))
    .filter((r) => (!query.agent || r.agent === query.agent) && (!query.problems || r.problem));
  return {
    agents: (["crawler", "research", "scoring", "strategist", "drafting", "sending", "replies"] as const).map(
      (agent) => ({
        agent,
        lastRunAt: runs.find((r) => r.agent === agent)?.at ?? null,
        runs24h: runs.filter((r) => r.agent === agent).length,
        runs7d: runs.filter((r) => r.agent === agent).length,
        problems7d: runs.filter((r) => r.agent === agent && r.problem).length,
        lastProblem: runs.find((r) => r.agent === agent && r.problem)?.result ?? null,
      }),
    ),
    spend: { monthUsd: 0, budgetUsd: 5, calls: 0, freeCalls: 0, refused: 0, byModel: [] },
    runs,
    next: null,
    query,
    notice,
    sample: true,
  };
}

export function parseRunsQuery(params: Record<string, string | string[] | undefined>): RunsQuery {
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const agent = one("agent");
  const before = one("before");
  return {
    agent: agent === "crawler" || agent === "research" || agent === "scoring" ? agent : undefined,
    problems: one("problems") === "true" || undefined,
    before: before && /^[0-9a-f-]{36}$/i.test(before) ? before : undefined,
  };
}

export function runsQueryString(q: RunsQuery) {
  const p = new URLSearchParams();
  if (q.agent) p.set("agent", q.agent);
  if (q.problems) p.set("problems", "true");
  if (q.before) p.set("before", q.before);
  const s = p.toString();
  return s ? `?${s}` : "";
}
