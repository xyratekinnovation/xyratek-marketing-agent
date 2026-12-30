import { notFound } from "next/navigation";
import { CampaignView } from "@/components/campaign-view";
import { Panel } from "@/components/ui";
import { loadCampaign } from "@/lib/api";
import {
  campaignBrandsAction,
  deleteCampaignAction,
  refreshAudienceAction,
  requestPlanAction,
  updateCampaignAction,
} from "../actions";

export const dynamic = "force-dynamic";

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await loadCampaign(id);
  if (result.state === "not_found") notFound();
  if (result.state === "error") {
    return (
      <Panel title="Could not load this campaign">
        <p className="text-[14px] text-muted">{result.message}</p>
      </Panel>
    );
  }
  return (
    <CampaignView
      campaign={result.campaign}
      editor={{
        update: updateCampaignAction,
        refresh: refreshAudienceAction,
        requestPlan: requestPlanAction,
        brands: campaignBrandsAction,
        remove: deleteCampaignAction,
      }}
    />
  );
}
