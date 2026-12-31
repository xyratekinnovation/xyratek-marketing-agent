import { CampaignsList } from "@/components/campaigns-list";
import { loadCampaigns } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function Campaigns() {
  return <CampaignsList data={await loadCampaigns()} />;
}
