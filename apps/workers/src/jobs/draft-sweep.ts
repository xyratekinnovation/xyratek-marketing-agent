// Every 2 minutes: for each campaign where someone pressed "Write first emails", keep about two days of first
// emails drafted (twice the daily limit), queueing the next brands in contact order. A small queue keeps drafts
// fresh and the free AI quota for the brands about to be contacted.
// Follow-ups (PR 24b) are drafted about a day before they are due, once every earlier email in the sequence has
// gone out (or a person rejected it), so a reviewer has time to read them. A brand that replied, bounced or
// asked to stop is "finished" and gets no more drafts.
import { schema, withWorkspace, type Database } from "@xyratek/db";
import type { Queue } from "bullmq";
import { sql } from "drizzle-orm";
import type { JobTypes } from "../queues.js";

/** Follow-ups are drafted this many hours before they are due. */
export const FOLLOW_UP_LEAD_HOURS = 24;

export async function draftSweep(
  db: Database,
  queue: Queue,
  perSweep: number,
  now: Date = new Date(),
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
    const nowIso = now.toISOString();
    const followUps = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ id: string; step: number }>(sql`
        select cl.id, next.step
        from campaign_leads cl
        join campaigns k on k.id = cl.campaign_id
        join messages f on f.campaign_lead_id = cl.id and f.step = 0 and f.sent_at is not null
        cross join lateral (
          select (e.ord - 1)::int as step, coalesce((e.value->>'day')::int, 0) as day
          from jsonb_array_elements(k.steps) with ordinality as e(value, ord)
          where e.ord > 1 and e.value->>'channel' = 'email'
            and not exists (select 1 from messages x where x.campaign_lead_id = cl.id and x.step = e.ord - 1)
          order by e.ord
          limit 1
        ) next
        where k.status = 'active' and cl.status = 'in_sequence'
          and f.sent_at + make_interval(days => next.day) - make_interval(hours => ${FOLLOW_UP_LEAD_HOURS})
              <= ${nowIso}::timestamptz
          and not exists (
            select 1 from messages p
            where p.campaign_lead_id = cl.id and p.step < next.step
              and p.sent_at is null and p.status not in ('rejected', 'skipped')
          )
        order by f.sent_at, cl.id
        limit ${perSweep}
      `),
    );
    const jobs = [...due.map((d) => ({ id: d.id, step: 0 })), ...followUps];
    for (const { id: campaignLeadId, step } of jobs) {
      const data: JobTypes["draft-message"]["data"] = { workspaceId, campaignLeadId, step };
      await queue.add("draft-message", data, { deduplication: { id: `draft:${campaignLeadId}:${step}` } });
      queued++;
    }
  }
  return { queued };
}
