// Every minute: queue draft campaigns whose plan was asked for (on creation, after an audience refresh, or
// "Ask the strategist again") and not made since.
import { schema, withWorkspace, type Database } from "@xyratek/db";
import type { Queue } from "bullmq";
import { sql } from "drizzle-orm";
import type { JobTypes } from "../queues.js";

export async function planSweep(db: Database, queue: Queue): Promise<JobTypes["plan-sweep"]["result"]> {
  const workspaces = await db.select({ id: schema.workspaces.id }).from(schema.workspaces);
  let queued = 0;
  for (const { id: workspaceId } of workspaces) {
    const due = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ id: string }>(sql`
        select id from campaigns
        where status = 'draft' and plan_requested_at is not null
          and (planned_at is null or planned_at < plan_requested_at)
        order by plan_requested_at limit 10
      `),
    );
    for (const { id: campaignId } of due) {
      const data: JobTypes["plan-campaign"]["data"] = { workspaceId, campaignId };
      await queue.add("plan-campaign", data, { deduplication: { id: `plan:${campaignId}` } });
      queued++;
    }
  }
  return { queued };
}
