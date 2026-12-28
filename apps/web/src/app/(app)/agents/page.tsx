import { AgentConsole } from "@/components/agent-console";
import { parseRunsQuery } from "@/lib/agents";
import { loadConsole } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function Agents({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <AgentConsole data={await loadConsole(parseRunsQuery(await searchParams))} />;
}
