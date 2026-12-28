// Every 10 minutes: queue brands whose scores are out of date. A brand is due when its website was read
// successfully and it has never been scored, or something changed since its last score: a new website
// check, new research, or an edit to Services and ICPs. With AI on, brands wait for their research first.
import { schema, withWorkspace, type Database } from "@xyratek/db";
import type { Queue } from "bullmq";
import { sql } from "drizzle-orm";
import type { JobTypes } from "../queues.js";

export async function scoreSweep(
  db: Database,
  queue: Queue,
  { perSweep, aiConfigured }: { perSweep: number; aiConfigured: boolean },
): Promise<JobTypes["score-sweep"]["result"]> {
  const workspaces = await db.select({ id: schema.workspaces.id }).from(schema.workspaces);
  let queued = 0;
  for (const { id: workspaceId } of workspaces) {
    if (queued >= perSweep) break;
    const due = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ id: string }>(sql`
        with targeting as (
          select greatest(
            (select coalesce(max(updated_at), 'epoch') from icps),
            (select coalesce(max(updated_at), 'epoch') from services)
          ) as changed
        )
        select c.id from companies c, targeting t
        where c.crawl_status = 'ok'
          and exists (select 1 from leads l where l.company_id = c.id)
          and not exists (select 1 from suppressions s where s.kind = 'domain' and s.value = c.domain)
          and (${!aiConfigured} or c.researched_at is not null)
          and coalesce(
                (select max(ls.created_at) from lead_scores ls join leads l on l.id = ls.lead_id where l.company_id = c.id),
                'epoch'
              ) < greatest(c.crawled_at, coalesce(c.researched_at, 'epoch'), t.changed)
        order by c.researched_at desc nulls last
        limit ${perSweep - queued}
      `),
    );
    for (const { id: companyId } of due) {
      const data: JobTypes["score-company"]["data"] = { workspaceId, companyId };
      await queue.add("score-company", data, { deduplication: { id: `score:${companyId}` } });
      queued++;
    }
  }
  return { queued };
}
