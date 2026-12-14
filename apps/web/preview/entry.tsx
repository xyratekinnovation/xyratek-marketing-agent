import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
import { HashRouter } from "./shims/router";
import { Shell } from "@/components/shell";
import { Company360 } from "@/components/company-360";
import Dashboard from "@/app/(app)/page";
import Review from "@/app/(app)/review/page";
import Leads from "@/app/(app)/leads/page";
import Campaigns from "@/app/(app)/campaigns/page";
import NewCampaign from "@/app/(app)/campaigns/new/page";
import Inbox from "@/app/(app)/inbox/page";
import Pipeline from "@/app/(app)/pipeline/page";
import Content from "@/app/(app)/content/page";
import Analytics from "@/app/(app)/analytics/page";
import Agents from "@/app/(app)/agents/page";
import { ServicesView } from "@/components/services-view";
import ImportPage from "@/app/(app)/import/page";
import Settings from "@/app/(app)/settings/page";
import Login from "@/app/login/page";
import { companies } from "@/lib/mock-data";
import { sampleServices } from "@/lib/services";

// The preview has no API, so the Services screen shows sample data.
const Services = () => <ServicesView {...sampleServices()} />;

const PAGES: Record<string, () => React.ReactNode> = {
  "/": Dashboard,
  "/review": Review,
  "/leads": Leads,
  "/campaigns": Campaigns,
  "/campaigns/new": NewCampaign,
  "/inbox": Inbox,
  "/pipeline": Pipeline,
  "/content": Content,
  "/analytics": Analytics,
  "/agents": Agents,
  "/services": Services,
  "/import": ImportPage,
  "/settings": Settings,
};

function render(path: string) {
  if (path === "/login") return <Login />;
  const lead = path.match(/^\/leads\/(co_\d+)$/);
  const Page = PAGES[path] ?? Dashboard;
  return (
    <Shell>
      <div key={path}>{lead && companies.some((c) => c.id === lead[1]) ? <Company360 id={lead[1]} /> : <Page />}</div>
    </Shell>
  );
}

createRoot(document.getElementById("root")!).render(<HashRouter>{render}</HashRouter>);
