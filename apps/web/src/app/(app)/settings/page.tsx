import { confirmCountryAction, withdrawCountryAction } from "@/app/actions/compliance";
import { AuditPanel } from "@/components/audit-panel";
import { CountryRules } from "@/components/country-rules";
import { SettingsView } from "@/components/settings-view";
import { TeamPanel } from "@/components/team-panel";
import { loadAudit, loadCompliance, loadMe, loadTeam } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function Settings() {
  const [team, me, compliance] = await Promise.all([loadTeam(), loadMe(), loadCompliance()]);
  // The audit log is for admins and growth managers; the API checks this too.
  const role = me.state === "ok" ? me.me.workspace.role : null;
  const audit =
    role === "admin" || role === "growth_manager"
      ? await loadAudit()
      : { state: "error" as const, message: "Only admins and growth managers can see the audit log." };
  return (
    <SettingsView
      team={<TeamPanel state={team} />}
      audit={<AuditPanel state={audit} />}
      countryRules={
        compliance ? (
          <CountryRules compliance={compliance} confirm={confirmCountryAction} withdraw={withdrawCountryAction} />
        ) : undefined
      }
    />
  );
}
