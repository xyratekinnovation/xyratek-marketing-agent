import { SettingsView } from "@/components/settings-view";
import { TeamPanel } from "@/components/team-panel";
import { loadTeam } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function Settings() {
  const team = await loadTeam();
  return <SettingsView team={<TeamPanel state={team} />} />;
}
