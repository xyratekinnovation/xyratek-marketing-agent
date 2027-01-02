// The sender: every minute, for each connected mailbox, sends at most one approved email, and only when the
// compliance gate says "pass" at that moment. Emails go out one at a time, a few minutes apart, within each
// mailbox's daily limit. An email is marked sent before it is handed to Gmail, so a crash can lose an email
// but never send one twice. Nothing is sent that a person did not approve (AGENTS.md rule 5).
// A follow-up (PR 24b) goes from the mailbox that sent the first email, as a reply in the same Gmail thread.
import {
  checkGate,
  decryptSecret,
  recordAudit,
  schema,
  withWorkspace,
  type Database,
  type Transaction,
} from "@xyratek/db";
import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { JobTypes } from "../queues.js";
import { MailboxAuthError, type MailTransport, SendRejected } from "../sending/gmail.js";
import { buildMime, newMessageId } from "../sending/mime.js";

export interface SendOptions {
  /** SENDING_DAILY_LIMIT: no mailbox or workspace sends more first emails than this in 24 hours. */
  dailyLimit: number;
  /** Minutes to wait between two emails from the same mailbox. */
  gapMinutes: number;
  /** MAILBOX_TOKEN_KEY, to read the mailbox's refresh token. */
  tokenKey: string;
  now?: () => Date;
  /** Tests only: sweep just these workspaces (the live sender always sweeps every one). */
  onlyWorkspaces?: string[];
}

type Mailbox = typeof schema.mailboxes.$inferSelect;

export async function sendSweep(
  db: Database,
  transport: MailTransport,
  opts: SendOptions,
): Promise<JobTypes["send-sweep"]["result"]> {
  const workspaces = await db
    .select({ id: schema.workspaces.id })
    .from(schema.workspaces)
    .where(opts.onlyWorkspaces ? inArray(schema.workspaces.id, opts.onlyWorkspaces) : undefined);
  let sent = 0;
  let checked = 0;
  for (const { id: workspaceId } of workspaces) {
    const mailboxes = await withWorkspace(db, workspaceId, (tx) =>
      tx.select().from(schema.mailboxes).where(eq(schema.mailboxes.status, "connected")),
    );
    const [ws] = await db
      .select({ paused: schema.workspaces.sendingPausedAt })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.id, workspaceId));
    for (const mailbox of mailboxes) {
      // A test email an admin asked for goes first, and that mailbox sends nothing else this minute.
      if (mailbox.testRequestedAt && (!mailbox.testSentAt || mailbox.testSentAt < mailbox.testRequestedAt)) {
        if (!ws?.paused && (await sendTest(db, transport, workspaceId, mailbox, opts))) sent++;
        continue;
      }
      const r = await sendOne(db, transport, workspaceId, mailbox, opts);
      checked += r.checked;
      if (r.sent) sent++;
    }
  }
  return { sent, checked };
}

async function sendOne(
  db: Database,
  transport: MailTransport,
  workspaceId: string,
  mailbox: Mailbox,
  opts: SendOptions,
): Promise<{ sent: boolean; checked: number }> {
  const now = opts.now?.() ?? new Date();
  if (mailbox.lastSentAt && now.getTime() - mailbox.lastSentAt.getTime() < opts.gapMinutes * 60_000) {
    return { sent: false, checked: 0 };
  }

  // Pick and claim the next email the gate lets through, in one transaction.
  const claimed = await withWorkspace(db, workspaceId, async (tx) => {
    // One sender per workspace at a time, so two workers cannot both take the same slot.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('sender'), hashtext(${workspaceId}))`);
    const [{ n: mailboxSent } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(schema.messages)
      .where(
        and(
          eq(schema.messages.mailboxId, mailbox.id),
          eq(schema.messages.step, 0),
          isNotNull(schema.messages.sentAt),
          gt(schema.messages.sentAt, new Date(now.getTime() - 24 * 3600_000)),
        ),
      );
    const firstEmailsLeft = Math.min(mailbox.dailyLimit, opts.dailyLimit) - mailboxSent;
    const candidates = await tx.execute<{ id: string; step: number }>(sql`
      select m.id, m.step from messages m
      join campaigns k on k.id = m.campaign_id
      join campaign_leads cl on cl.id = m.campaign_lead_id
      where m.status = 'approved' and m.sent_at is null and k.status = 'active'
        and (
          (m.step = 0 and cl.status = 'planned')
          or (m.step > 0 and cl.status = 'in_sequence' and exists (
            select 1 from messages f
            where f.campaign_lead_id = m.campaign_lead_id and f.step = 0 and f.mailbox_id = ${mailbox.id}
              and f.provider_thread_id is not null
          ))
        )
      order by m.step desc, k.started_at, cl.position, m.id
      limit 25
    `);
    let checked = 0;
    for (const c of candidates) {
      if (c.step === 0 && firstEmailsLeft <= 0) continue;
      checked++;
      const gate = await checkGate(tx, c.id, { dailyLimit: opts.dailyLimit, now });
      if (gate.verdict !== "pass") continue;
      const rfcMessageId = newMessageId(mailbox.email);
      const [m] = await tx
        .update(schema.messages)
        .set({ sentAt: now, mailboxId: mailbox.id, rfcMessageId, updatedAt: now })
        .where(
          and(eq(schema.messages.id, c.id), isNull(schema.messages.sentAt), eq(schema.messages.status, "approved")),
        )
        .returning();
      if (!m) continue;
      const [to] = await tx.select().from(schema.contacts).where(eq(schema.contacts.id, m.contactId!));
      const [k] = await tx
        .select({ steps: schema.campaigns.steps })
        .from(schema.campaigns)
        .where(eq(schema.campaigns.id, m.campaignId));
      const earlier =
        m.step > 0
          ? await tx
              .select({
                step: schema.messages.step,
                threadId: schema.messages.providerThreadId,
                rfc: schema.messages.rfcMessageId,
              })
              .from(schema.messages)
              .where(
                and(
                  eq(schema.messages.campaignLeadId, m.campaignLeadId),
                  lt(schema.messages.step, m.step),
                  isNotNull(schema.messages.sentAt),
                ),
              )
              .orderBy(asc(schema.messages.step))
          : [];
      const thread = {
        threadId: earlier.find((e) => e.step === 0)?.threadId ?? undefined,
        references: earlier.flatMap((e) => (e.rfc ? [e.rfc] : [])),
        last: !(k?.steps ?? []).slice(m.step + 1).some((x) => x.channel === "email"),
      };
      return { message: m, to: to!, thread, checked };
    }
    return { message: null, checked } as const;
  });
  if (!claimed.message) return { sent: false, checked: claimed.checked };
  const { message, to, thread } = claimed;

  try {
    const raw = buildMime({
      from: { name: mailbox.displayName, email: mailbox.email },
      to: { name: to.name, email: to.email! },
      subject: message.subject,
      body: message.body,
      messageId: message.rfcMessageId!,
      date: now,
      references: thread.references,
    });
    const refreshToken = decryptSecret(mailbox.refreshTokenEnc, opts.tokenKey);
    const ids = await transport.send({ refreshToken, raw, threadId: thread.threadId });
    await withWorkspace(db, workspaceId, async (tx) => {
      await tx
        .update(schema.messages)
        .set({ status: "sent", providerMessageId: ids.id, providerThreadId: ids.threadId, updatedAt: new Date() })
        .where(eq(schema.messages.id, message.id));
      await tx
        .update(schema.mailboxes)
        .set({ lastSentAt: now, lastError: null, updatedAt: new Date() })
        .where(eq(schema.mailboxes.id, mailbox.id));
      const [cl] = await tx
        .update(schema.campaignLeads)
        // After the last email of the sequence, the brand's part of the campaign is done.
        .set({ status: thread.last ? "finished" : "in_sequence", updatedAt: new Date() })
        .where(
          and(
            eq(schema.campaignLeads.id, message.campaignLeadId),
            inArray(schema.campaignLeads.status, ["planned", "in_sequence"]),
          ),
        )
        .returning({ leadId: schema.campaignLeads.leadId });
      if (cl) {
        await tx
          .update(schema.leads)
          .set({ status: "in_sequence", updatedAt: new Date() })
          .where(
            and(eq(schema.leads.id, cl.leadId), sql`${schema.leads.status} in ('approved', 'drafted', 'qualified')`),
          );
      }
      await audit(tx, workspaceId, message, "message.sent", { step: message.step });
    });
    return { sent: true, checked: claimed.checked };
  } catch (err) {
    await withWorkspace(db, workspaceId, async (tx) => {
      if (err instanceof SendRejected) {
        // Gmail will never take this email: keep it out of the queue, and say why.
        await tx
          .update(schema.messages)
          .set({ status: "bounced", warnings: [...message.warnings, `Gmail refused it: ${err.message}`] })
          .where(eq(schema.messages.id, message.id));
        await audit(tx, workspaceId, message, "message.send_failed", {
          step: message.step,
          reason: "Gmail refused this email",
        });
        return;
      }
      // Not sent: put the email back so it goes out later.
      await tx
        .update(schema.messages)
        .set({ sentAt: null, mailboxId: null, rfcMessageId: null })
        .where(eq(schema.messages.id, message.id));
      const reason =
        err instanceof MailboxAuthError
          ? "the mailbox's Google access was removed or expired; reconnect it in Settings › Mailboxes"
          : "Gmail could not be reached; it is tried again shortly";
      await tx
        .update(schema.mailboxes)
        .set({
          ...(err instanceof MailboxAuthError ? { status: "error" } : {}),
          lastError: reason[0]!.toUpperCase() + reason.slice(1) + ".",
          updatedAt: new Date(),
        })
        .where(eq(schema.mailboxes.id, mailbox.id));
      await audit(tx, workspaceId, message, "message.send_failed", { step: message.step, reason });
    });
    return { sent: false, checked: claimed.checked };
  }
}

/**
 * The test email from Settings › Mailboxes: from the mailbox to its own address, never to anyone else, so it
 * needs no approval or gate (AGENTS.md rule 15). It proves Google access and sending work. Not sent while
 * sending is paused.
 */
async function sendTest(
  db: Database,
  transport: MailTransport,
  workspaceId: string,
  mailbox: Mailbox,
  opts: SendOptions,
): Promise<boolean> {
  const now = opts.now?.() ?? new Date();
  const me = { name: mailbox.displayName, email: mailbox.email };
  const raw = buildMime({
    from: me,
    to: me,
    subject: "Xyratek test email",
    body: [
      `This is a test email from the Xyratek system, sent ${now.toUTCString()}.`,
      "",
      "It shows that this mailbox is connected and can send. It went only to this mailbox: no brand received anything.",
      "You can delete it.",
    ].join("\n"),
    messageId: newMessageId(mailbox.email),
    date: now,
  });
  try {
    await transport.send({ refreshToken: decryptSecret(mailbox.refreshTokenEnc, opts.tokenKey), raw });
  } catch (err) {
    const words =
      err instanceof MailboxAuthError
        ? "The test email was not sent: the mailbox's Google access was removed or expired. Reconnect it."
        : err instanceof SendRejected
          ? `The test email was refused by Gmail: ${err.message}`
          : "The test email could not reach Gmail yet; it is tried again within a minute.";
    await withWorkspace(db, workspaceId, (tx) =>
      tx
        .update(schema.mailboxes)
        .set({
          lastError: words,
          ...(err instanceof MailboxAuthError ? { status: "error" } : {}),
          ...(err instanceof SendRejected ? { testRequestedAt: null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.mailboxes.id, mailbox.id)),
    );
    return false;
  }
  await withWorkspace(db, workspaceId, async (tx) => {
    await tx
      .update(schema.mailboxes)
      .set({ testSentAt: now, lastError: null, updatedAt: new Date() })
      .where(eq(schema.mailboxes.id, mailbox.id));
    await recordAudit(tx, {
      workspaceId,
      actorType: "agent",
      actorId: "sending",
      action: "mailbox.test_sent",
      entityType: "mailbox",
      entityId: mailbox.id,
      data: {},
    });
  });
  return true;
}

const audit = (
  tx: Transaction,
  workspaceId: string,
  m: typeof schema.messages.$inferSelect,
  action: string,
  data: Record<string, unknown>,
) =>
  recordAudit(tx, {
    workspaceId,
    actorType: "agent",
    actorId: "sending",
    action,
    entityType: "company",
    entityId: m.companyId,
    data: { campaignId: m.campaignId, ...data },
  });
