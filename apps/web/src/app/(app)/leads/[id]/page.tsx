import { notFound } from "next/navigation";
import { Company360 } from "@/components/company-360";
import { Panel } from "@/components/ui";
import { loadCompany } from "@/lib/api";
import { leadAction, websiteCheckAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function Company360Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await loadCompany(id);
  if (result.state === "not_found") notFound();
  if (result.state === "error") {
    return (
      <Panel title="Could not load this brand">
        <p className="text-[14px] text-muted">{result.message}</p>
      </Panel>
    );
  }
  return <Company360 company={result.company} editor={{ act: leadAction, checkWebsite: websiteCheckAction }} />;
}
