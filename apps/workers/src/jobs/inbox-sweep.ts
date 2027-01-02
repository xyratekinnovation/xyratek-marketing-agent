// Every 5 minutes: reads new mail in each connected mailbox and keeps only what came back in threads we
// started: replies, out-of-office answers, bounces and opt-outs. Everything else in the mailbox is looked at
// only to see that it is not ours, and never stored. Fixed rules sort each one (no AI):
//   bounce       the email is marked bounced, the address is marked not working, the brand's sequence stops
//   opt-out      the address goes on the do-not-contact list, the sequence stops, the lead is closed
//   reply        the sequence stops, the lead is Replied, and it waits in the Inbox for a person to sort
//   auto-reply   stored, nothing else changes: the sequence carries on
import { decryptSecret, recordAudit, schema, withWorkspace, type Database, type Transaction } from "@xyratek/db";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { JobTypes } from "../queues.js";
import { classify, messageIdsIn, newText } from "../replies/classify.js";
import { parseGmail } from "../replies/gmail-message.js";
import { MailboxAuthError, type MailReader, ReadNotAllowed } from "../sending/gmail.js";

export interface InboxOptions {
  tokenKey: string;
  /** Messages looked at per mailbox per sweep. */
  maxPerSweep?: number;
  now?: () => Date;
  /** Tests only: sweep just these workspaces (the live reader always sweeps every one). */
  onlyWorkspaces?: string[];
}

type Mailbox = typeof schema.mailboxes.$inferSelect;
type Message = typeof schema.messages.$inferSelect;

export async function inboxSweep(
  db: Database,
  reader: MailReader,
  opts: InboxOptions,
): Promise<JobTypes["inbox-sweep"]["result"]> {
  const workspaces = await db
    .select({ id: schema.workspaces.id })
    .from(schema.workspaces)
    .where(opts.onlyWorkspaces ? inArray(schema.workspaces.id, opts.onlyWorkspaces) : undefined);
  const found = { reply: 0, auto_reply: 0, bounce: 0, opt_out: 0 };
  for (const { id: workspaceId } of workspaces) {
    const mailboxes = await withWorkspace(db, workspaceId, (tx) =>
      tx.select().from(schema.mailboxes).where(eq(schema.mailboxes.status, "connected")),
    );
    for (const mailbox of mailboxes) {
      const r = await readMailbox(db, reader, workspaceId, mailbox, opts);
      for (const k of Object.keys(found) as (keyof typeof found)[]) found[k] += r[k];
    }
  }
  return found;
}

async function readMailbox(
  db: Database,
  reader: MailReader,
  workspaceId: string,
  mailbox: Mailbox,
  opts: InboxOptions,
) {
  const found = { reply: 0, auto_reply: 0, bounce: 0, opt_out: 0 };
  const startedAt = opts.now?.() ?? new Date();
  // Look back 10 minutes past the last check, so nothing that arrived during a check is missed.
  const since = new Date((mailbox.inboxCheckedAt ?? mailbox.createdAt).getTime() - 10 * 60_000);
  let refreshToken: string;
  try {
    refreshToken = decryptSecret(mailbox.refreshTokenEnc, opts.tokenKey);
  } catch {
    await note(db, workspaceId, mailbox, {
      status: "error",
      lastError: "The mailbox's access could not be read. Reconnect it.",
    });
    return found;
  }
  let ids: string[];
  try {
    ids = await reader.list({
      refreshToken,
      query: `after:${Math.floor(since.getTime() / 1000)} -from:me`,
      max: opts.maxPerSweep ?? 200,
    });
  } catch (err) {
    if (err instanceof MailboxAuthError) {
      await note(db, workspaceId, mailbox, {
        status: "error",
        lastError: "The mailbox's Google access was removed or expired. Reconnect it in Settings › Mailboxes.",
      });
    } else if (err instanceof ReadNotAllowed) {
      await note(db, workspaceId, mailbox, {
        lastError: "Replies cannot be read: reconnect the mailbox and allow reading email.",
      });
    }
    return found;
  }

  // Skip what is already stored.
  const known = new Set(
    ids.length
      ? (
          await withWorkspace(db, workspaceId, (tx) =>
            tx
              .select({ id: schema.replies.providerMessageId })
              .from(schema.replies)
              .where(inArray(schema.replies.providerMessageId, ids)),
          )
        ).map((r) => r.id)
      : [],
  );

  for (const id of ids.filter((x) => !known.has(x)).reverse()) {
    let parsed: ReturnType<typeof parseGmail>;
    try {
      parsed = parseGmail(await reader.get({ refreshToken, id }));
    } catch {
      continue; // Tried again next sweep (the look-back covers it).
    }
    if (parsed.fromEmail === mailbox.email.toLowerCase()) continue;
    const kind = await withWorkspace(db, workspaceId, async (tx) => {
      const ours = await matchOurEmail(tx, mailbox, parsed.threadId, parsed.text);
      // Not in a thread we started: not ours to keep.
      if (!ours) return null;
      const kind = classify(parsed);
      const [stored] = await tx
        .insert(schema.replies)
        .values({
          workspaceId,
          messageId: ours.id,
          companyId: ours.companyId,
          contactId: ours.contactId,
          mailboxId: mailbox.id,
          providerMessageId: parsed.id,
          providerThreadId: parsed.threadId,
          kind,
          fromEmail: parsed.fromEmail.slice(0, 320),
          subject: parsed.subject.slice(0, 500),
          bodyText: kind === "bounce" ? "" : newText(parsed.text),
          receivedAt: parsed.receivedAt,
          ...(kind === "opt_out" ? { sortedAs: "opt_out" as const, sortedAt: new Date() } : {}),
        })
        .onConflictDoNothing()
        .returning({ id: schema.replies.id });
      if (!stored) return null;
      await applyEffects(tx, workspaceId, ours, kind);
      return kind;
    });
    if (kind) found[kind]++;
  }
  await note(db, workspaceId, mailbox, {
    inboxCheckedAt: startedAt,
    ...(mailbox.lastError?.startsWith("Replies cannot") ? { lastError: null } : {}),
  });
  return found;
}

/** Our sent email this incoming one belongs to: same Gmail thread, or (for bounces) our Message-ID quoted in it. */
async function matchOurEmail(
  tx: Transaction,
  mailbox: Mailbox,
  threadId: string,
  text: string,
): Promise<Message | null> {
  const [inThread] = await tx
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.mailboxId, mailbox.id), eq(schema.messages.providerThreadId, threadId)))
    .orderBy(sql`${schema.messages.step} desc`)
    .limit(1);
  if (inThread) return inThread;
  const quoted = messageIdsIn(text).filter((id) => id.endsWith(`@${mailbox.email.split("@")[1]}>`));
  if (!quoted.length) return null;
  const [byId] = await tx
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.mailboxId, mailbox.id), inArray(schema.messages.rfcMessageId, quoted)))
    .limit(1);
  return byId ?? null;
}

const CANCELLED: Record<string, string> = {
  reply: "Cancelled: the brand replied before this follow-up went out.",
  bounce: "Cancelled: the first email bounced.",
  opt_out: "Cancelled: the person asked us to stop.",
};

async function applyEffects(tx: Transaction, workspaceId: string, m: Message, kind: string) {
  if (kind === "auto_reply") return;
  const stop = () =>
    tx
      .update(schema.campaignLeads)
      .set({ status: "finished", updatedAt: new Date() })
      .where(eq(schema.campaignLeads.id, m.campaignLeadId))
      .returning({ leadId: schema.campaignLeads.leadId });
  const [cl] = await stop();
  // Follow-ups not yet sent are cancelled, so nobody reviews or sends an email the brand no longer needs.
  await tx
    .update(schema.messages)
    .set({
      status: "skipped",
      warnings: sql`${schema.messages.warnings} || ${JSON.stringify([CANCELLED[kind] ?? CANCELLED.reply])}::jsonb`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.messages.campaignLeadId, m.campaignLeadId),
        isNull(schema.messages.sentAt),
        inArray(schema.messages.status, ["drafted", "approved"]),
      ),
    );
  const lead = (status: "replied" | "closed") =>
    cl
      ? tx.update(schema.leads).set({ status, updatedAt: new Date() }).where(eq(schema.leads.id, cl.leadId))
      : Promise.resolve();
  const [contact] = m.contactId
    ? await tx.select().from(schema.contacts).where(eq(schema.contacts.id, m.contactId))
    : [];

  if (kind === "bounce") {
    await tx
      .update(schema.messages)
      .set({ status: "bounced", updatedAt: new Date() })
      .where(eq(schema.messages.id, m.id));
    if (contact) {
      await tx
        .update(schema.contacts)
        .set({ emailStatus: "invalid", updatedAt: new Date() })
        .where(eq(schema.contacts.id, contact.id));
    }
  } else if (kind === "opt_out") {
    if (contact?.email) {
      await tx
        .insert(schema.suppressions)
        .values({ workspaceId, kind: "email", value: contact.email, reason: "Replied asking not to be emailed" })
        .onConflictDoNothing();
    }
    await lead("closed");
  } else {
    await lead("replied");
  }
  await recordAudit(tx, {
    workspaceId,
    actorType: "agent",
    actorId: "replies",
    action: kind === "bounce" ? "message.bounced" : kind === "opt_out" ? "reply.opt_out" : "reply.received",
    entityType: "company",
    entityId: m.companyId,
    data: { campaignId: m.campaignId, step: m.step },
  });
}

const note = (db: Database, workspaceId: string, mailbox: Mailbox, set: Partial<Mailbox>) =>
  withWorkspace(db, workspaceId, (tx) =>
    tx
      .update(schema.mailboxes)
      .set({ ...set, updatedAt: new Date() })
      .where(eq(schema.mailboxes.id, mailbox.id)),
  );
