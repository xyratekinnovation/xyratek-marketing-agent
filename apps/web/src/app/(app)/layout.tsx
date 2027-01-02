import { redirect } from "next/navigation";
import type { Account } from "@/components/account";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { loadCompliance, loadInboxCount, loadMe, loadReviewCount } from "@/lib/api";

// Every signed-in page checks the session on each request.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const result = await loadMe();
  if (result.state === "signed_out") redirect("/login");
  if (result.state === "no_access") return <NoAccess message={result.message} />;
  if (result.state === "api_down") {
    return (
      <AppShell notice={`Could not check your access: ${result.message} Showing sample screens.`}>{children}</AppShell>
    );
  }
  const { me } = result;
  const [reviewWaiting, inboxToSort, compliance] = await Promise.all([
    loadReviewCount(),
    loadInboxCount(),
    loadCompliance(),
  ]);
  const account: Account = {
    name: me.name,
    email: me.email,
    role: me.workspace.role,
    workspace: { id: me.workspace.id, name: me.workspace.name },
    workspaces: me.workspaces.map((w) => ({ id: w.id, name: w.name, role: w.role })),
    reviewWaiting,
    inboxToSort,
    sendingPaused: compliance?.sendingPaused ?? false,
  };
  return <AppShell account={account}>{children}</AppShell>;
}
