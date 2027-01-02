import { InboxView } from "@/components/inbox-view";
import { Panel } from "@/components/ui";
import { loadInbox } from "@/lib/api";
import { parseShow } from "@/lib/inbox";
import { sortReplyAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function Inbox({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const show = parseShow((await searchParams).show);
  const state = await loadInbox(show);
  if (state.state === "forbidden") {
    return (
      <Panel title="Inbox">
        <p className="text-[14px] text-muted">
          Replies hold people&apos;s details, so only reviewers, growth managers and admins can read them.
        </p>
      </Panel>
    );
  }
  return (
    <InboxView
      show={show}
      items={state.data}
      toSort={state.toSort}
      notice={state.notice}
      sort={state.sample ? undefined : sortReplyAction}
    />
  );
}
