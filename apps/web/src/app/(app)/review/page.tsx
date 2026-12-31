import { ReviewQueue } from "@/components/review-queue";
import { loadReviewQueue } from "@/lib/api";
import { approveAction, redraftAction, rejectAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function Review({ searchParams }: { searchParams: Promise<{ campaign?: string }> }) {
  const { campaign } = await searchParams;
  const state = await loadReviewQueue(campaign && /^[0-9a-f-]{36}$/i.test(campaign) ? campaign : undefined);
  return (
    <ReviewQueue
      items={state.items}
      total={state.total}
      notice={state.notice}
      editor={state.sample ? undefined : { approve: approveAction, reject: rejectAction, redraft: redraftAction }}
    />
  );
}
