import { NewCampaign } from "@/components/new-campaign";
import { loadCampaignOptions } from "@/lib/api";
import { createCampaignAction, previewAudienceAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewCampaignPage() {
  const { options, sample, notice } = await loadCampaignOptions();
  return (
    <NewCampaign
      options={options}
      notice={notice}
      editor={sample ? undefined : { preview: previewAudienceAction, create: createCampaignAction }}
    />
  );
}
