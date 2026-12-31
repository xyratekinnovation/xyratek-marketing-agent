// Every 2 minutes: for each campaign where someone pressed "Write first emails", keep about two days of first
// emails drafted (twice the daily limit), queueing the next brands in contact order. A small queue keeps drafts
// fresh and the free AI quota for the brands about to be contacted.
import { schema, withWorkspace, type Database } from "@xyratek/db";
import type { Queue } from "bullmq";
import { sql } from "drizzle-orm";
import type { JobTypes } from "../queues.js";

export async function draftSweep(
  db: Database,
  queue: Queue,
  perSweep: number,
): Promise<JobTypes["draft-sweep"]["result"]> {
  const workspaces = await db.select({ id: schema.workspaces.id }).from(schema.workspaces);
  let queued = 0;
  for (const { id: workspaceId } of workspaces) {
    const due = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ id: string }>(sql`
        with ready as (
          select k.id, k.daily_cap * 2 - (
            select count(*) from messages m
            where m.campaign_id = k.id and m.step = 0 and m.status in ('drafted', 'approved')
          ) as room
          from campaigns k
          where k.status in ('draft', 'active') and k.drafts_requested_at is not null
        )
        select cl.id from ready
        cross join lateral (
          select cl.id from campaign_leads cl
          where cl.campaign_id = ready.id and cl.status = 'planned'
            and not exists (select 1 from messages m where m.campaign_lead_id = cl.id and m.step = 0)
          order by cl.position
          limit greatest(0, least(ready.room, ${perSweep}))
        ) cl
      `),
    );
    for (const { id: campaignLeadId } of due) {
      const data: JobTypes["draft-message"]["data"] = { workspaceId, campaignLeadId, step: 0 };
      await queue.add("draft-message", data, { deduplication: { id: `draft:${campaignLeadId}:0` } });
      queued++;
    }
  }
  return { queued };
}
