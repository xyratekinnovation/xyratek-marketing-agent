// Every few minutes: find brands whose website is due a read and queue them. Order: "Check website now"
// requests, then brands never read, then brands not read for CRAWL_REFRESH_DAYS. Brands on the
// do-not-contact list are left alone.
import { schema, withWorkspace, type Database } from "@xyratek/db";
import type { Queue } from "bullmq";
import { and, asc, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { JobTypes } from "../queues.js";

export async function crawlSweep(
  db: Database,
  queue: Queue,
  { perSweep, refreshDays }: { perSweep: number; refreshDays: number },
): Promise<JobTypes["crawl-sweep"]["result"]> {
  // The list of workspaces is not workspace data; each workspace's brands are read inside withWorkspace.
  const workspaces = await db.select({ id: schema.workspaces.id }).from(schema.workspaces);
  const stale = new Date(Date.now() - refreshDays * 86_400_000);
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
            or(isNotNull(c.crawlRequestedAt), isNull(c.crawledAt), lt(c.crawledAt, stale)),
            sql`not exists (select 1 from suppressions s where s.kind = 'domain' and s.value = ${c.domain})`,
            sql`${c.source} <> 'sample'`,
          ),
        )
        .orderBy(
          sql`${c.crawlRequestedAt} is null`,
          sql`${c.crawledAt} is not null`,
          asc(c.crawledAt),
          asc(c.createdAt),
        )
        .limit(perSweep - queued),
    );
    for (const { id: companyId } of due) {
      const data: JobTypes["crawl-company"]["data"] = { workspaceId, companyId };
      // One waiting or running crawl per brand: a second request while one is queued is dropped.
      await queue.add("crawl-company", data, { deduplication: { id: `crawl:${companyId}` } });
      queued++;
    }
  }
  return { queued };
}
