import { LeadsView } from "@/components/leads-view";
import { loadLeads } from "@/lib/api";
import { parseLeadQuery } from "@/lib/leads";
import { exportLeadsAction, leadAction } from "./actions";

// Read from the API on every request, never at build time.
export const dynamic = "force-dynamic";

export default async function Leads({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const data = await loadLeads(parseLeadQuery(await searchParams));
  return <LeadsView data={data} editor={{ act: leadAction, exportCsv: exportLeadsAction }} />;
}
