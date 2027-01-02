import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
import { HashRouter } from "./shims/router";
import { Shell } from "@/components/shell";
import { Company360 } from "@/components/company-360";
import Dashboard from "@/app/(app)/page";
import { ReviewQueue } from "@/components/review-queue";
import { sampleReview } from "@/lib/review";
import { LeadsView } from "@/components/leads-view";
import { CampaignsList } from "@/components/campaigns-list";
import { NewCampaign } from "@/components/new-campaign";
import { sampleCampaigns, sampleOptions } from "@/lib/campaigns";
import { InboxView } from "@/components/inbox-view";
import { sampleInbox } from "@/lib/inbox";
import Pipeline from "@/app/(app)/pipeline/page";
import Content from "@/app/(app)/content/page";
import Analytics from "@/app/(app)/analytics/page";
import { AgentConsole } from "@/components/agent-console";
import { sampleConsole } from "@/lib/agents";
import { ServicesView } from "@/components/services-view";
import { ImportView } from "@/components/import-view";
import { SettingsView } from "@/components/settings-view";
import { GlossaryView, HandbookView } from "@/components/help-pages";
import { LoginView } from "@/components/login-view";
import { Panel } from "@/components/ui";
import { sampleServices } from "@/lib/services";
import { parseLeadQuery, sampleCompany, sampleLeads } from "@/lib/leads";

// The preview has no API or sign-in: screens show sample data.
const SAMPLE_TEAM = [
  ["Priya S.", "priya@xyratek.example", "Admin"],
  ["Karthik R.", "karthik@xyratek.example", "Growth manager"],
  ["Divya M.", "divya@xyratek.example", "Reviewer"],
  ["Arun K.", "arun@xyratek.example", "Viewer"],
];
const Settings = () => (
  <SettingsView
    team={
      <Panel pad={false} title="Team">
        <table className="w-full text-[14px]">
          <tbody>
            {SAMPLE_TEAM.map(([name, email, role]) => (
              <tr key={email} className="border-t border-line first:border-t-0">
                <td className="px-5 py-3 font-semibold">{name}</td>
                <td className="px-3 py-3 text-muted">{email}</td>
                <td className="px-5 py-3">{role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    }
  />
);
const Login = () => <LoginView />;
const Services = () => <ServicesView {...sampleServices()} />;
const Leads = () => <LeadsView data={sampleLeads(parseLeadQuery({}))} />;

const PAGES: Record<string, () => React.ReactNode> = {
  "/": Dashboard,
  "/review": () => <ReviewQueue {...sampleReview()} />,
  "/leads": Leads,
  "/campaigns": () => <CampaignsList data={sampleCampaigns()} />,
  "/campaigns/new": () => <NewCampaign options={sampleOptions()} />,
  "/inbox": () => <InboxView show="all" items={sampleInbox().data} toSort={sampleInbox().toSort} />,
  "/pipeline": Pipeline,
  "/content": Content,
  "/analytics": Analytics,
  "/agents": () => <AgentConsole data={sampleConsole({})} />,
  "/services": Services,
  "/import": () => <ImportView />,
  "/settings": Settings,
  "/help": HandbookView,
  "/help/glossary": GlossaryView,
};

function render(path: string) {
  if (path === "/login") return <Login />;
  const lead = path.match(/^\/leads\/(co_\d+)$/);
  const Page = PAGES[path] ?? Dashboard;
  return (
    <Shell>
      <div key={path}>
        {lead && sampleCompany(lead[1]) ? <Company360 company={sampleCompany(lead[1])!} /> : <Page />}
      </div>
    </Shell>
  );
}

createRoot(document.getElementById("root")!).render(<HashRouter>{render}</HashRouter>);
