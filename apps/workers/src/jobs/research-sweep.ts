// Every 10 minutes: queue brands whose website was read successfully but not researched since.
// A new website check (monthly, or Check website now) therefore leads to fresh research.
import { schema, withWorkspace, type Database } from "@xyratek/db";
import type { Queue } from "bullmq";
import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm";
import type { JobTypes } from "../queues.js";

export async function researchSweep(
  db: Database,
  queue: Queue,
  { perSweep }: { perSweep: number },
): Promise<JobTypes["research-sweep"]["result"]> {
  const workspaces = await db.select({ id: schema.workspaces.id }).from(schema.workspaces);
  let queued = 0;
  for (const { id: workspaceId } of workspaces) {
    if (queued >= perSweep) break;
    const c = schema.companies;
    const due = await withWorkspace(db, workspaceId, (tx) =>
      tx
        .select({ id: c.id })
        .from(c)
        .where(
          and(
            eq(c.crawlStatus, "ok"),
            or(isNull(c.researchedAt), lt(c.researchedAt, c.crawledAt)),
            sql`not exists (select 1 from suppressions s where s.kind = 'domain' and s.value = ${c.domain})`,
          ),
        )
        .orderBy(sql`${c.researchedAt} is not null`, asc(c.crawledAt))
        .limit(perSweep - queued),
    );
    for (const { id: companyId } of due) {
      const data: JobTypes["research-company"]["data"] = { workspaceId, companyId };
      await queue.add("research-company", data, { deduplication: { id: `research:${companyId}` } });
      queued++;
    }
  }
  return { queued };
}
