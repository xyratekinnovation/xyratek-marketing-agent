import { confirmCountryAction, withdrawCountryAction } from "@/app/actions/compliance";
import {
  connectMailboxAction,
  removeMailboxAction,
  testMailboxAction,
  setMailboxLimitAction,
} from "@/app/actions/mailboxes";
import { AuditPanel } from "@/components/audit-panel";
import { CountryRules } from "@/components/country-rules";
import { MailboxesPanel } from "@/components/mailboxes-panel";
import { SettingsView } from "@/components/settings-view";
import { TeamPanel } from "@/components/team-panel";
import { loadAudit, loadCompliance, loadMailboxes, loadMe, loadTeam } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function Settings({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; connected?: string; mailboxError?: string }>;
}) {
  const q = await searchParams;
  const [team, me, compliance, mailboxes] = await Promise.all([
    loadTeam(),
    loadMe(),
    loadCompliance(),
    loadMailboxes(),
  ]);
  const notice = q.connected
    ? { tone: "ok" as const, text: `Connected ${q.connected}. Approved emails can now go out from it.` }
    : q.mailboxError
      ? { tone: "bad" as const, text: q.mailboxError }
      : undefined;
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
      initialTab={q.tab}
      mailboxes={
        mailboxes ? (
          <MailboxesPanel
            mailboxes={mailboxes}
            notice={notice}
            connect={connectMailboxAction}
            setLimit={setMailboxLimitAction}
            remove={removeMailboxAction}
            test={testMailboxAction}
          />
        ) : undefined
      }
      countryRules={
        compliance ? (
          <CountryRules compliance={compliance} confirm={confirmCountryAction} withdraw={withdrawCountryAction} />
        ) : undefined
      }
    />
  );
}
