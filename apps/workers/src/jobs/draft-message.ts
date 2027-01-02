// The drafting agent: writes one email for one brand in a campaign: a first email, or a follow-up (PR 24b) that
// goes to the same person in the same thread. The AI ("bulk", free Gemini) writes a
// template from the brand's public facts only; code picks the person, fills in their name, adds the footer,
// and stores both. A draft the checks reject is replaced by the plain template, so nothing unbacked is kept.
// Nothing is sent: every draft waits for a person in the review queue (PR 21).
import { ModelCallRefused, type ModelGateway } from "@xyratek/ai";
import {
  DEFAULT_SENDER,
  EMAIL_FOOTER,
  fillTemplate,
  firstNameOf,
  pickContact,
  recordAudit,
  schema,
  withWorkspace,
  type Database,
} from "@xyratek/db";
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import {
  buildDraftPrompt,
  checkDraft,
  type Draft,
  type DraftInput,
  DraftRejected,
  templateDraft,
} from "../drafting/draft.js";
import type { JobTypes } from "../queues.js";

export const DRAFT_VERSION = "drafts-v1";
export const TEMPLATE_VERSION = "template-v1";
/** Findings given to the AI per email. */
const FINDINGS = 8;

export async function draftMessage(
  db: Database,
  gateway: ModelGateway | null,
  { workspaceId, campaignLeadId, step }: JobTypes["draft-message"]["data"],
  jobId?: string,
): Promise<JobTypes["draft-message"]["result"]> {
  const loaded = await withWorkspace(db, workspaceId, async (tx) => {
    const [row] = await tx
      .select({ cl: schema.campaignLeads, campaign: schema.campaigns, company: schema.companies })
      .from(schema.campaignLeads)
      .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.campaignLeads.campaignId))
      .innerJoin(schema.companies, eq(schema.companies.id, schema.campaignLeads.companyId))
      .where(eq(schema.campaignLeads.id, campaignLeadId));
    if (!row) return null;
    const [existing] = await tx
      .select({ id: schema.messages.id })
      .from(schema.messages)
      .where(and(eq(schema.messages.campaignLeadId, campaignLeadId), eq(schema.messages.step, step)));
    const [service] = await tx
      .select()
      .from(schema.services)
      .where(and(eq(schema.services.offer, row.campaign.offer), eq(schema.services.active, true)))
      .limit(1);
    const [creator] = row.campaign.createdByUserId
      ? await tx
          .select({ name: schema.users.name })
          .from(schema.users)
          .where(eq(schema.users.id, row.campaign.createdByUserId))
      : [];
    const signals = await tx
      .select()
      .from(schema.signals)
      .where(eq(schema.signals.companyId, row.company.id))
      .orderBy(
        desc(sql`${row.campaign.offer} = any(${schema.signals.supports})`),
        sql`${schema.signals.label} like 'Breaks a rule%'`,
        desc(schema.signals.seenAt),
      )
      .limit(FINDINGS);
    // Follow-ups go to whoever got the first email, in its thread; a first email picks the best person.
    const earlier =
      step > 0
        ? await tx
            .select()
            .from(schema.messages)
            .where(and(eq(schema.messages.campaignLeadId, campaignLeadId), lt(schema.messages.step, step)))
            .orderBy(asc(schema.messages.step))
        : [];
    const first = earlier.find((m) => m.step === 0);
    const contact =
      step === 0
        ? await pickContact(tx, row.company.id)
        : first?.contactId
          ? ((
              await tx
                .select({
                  id: schema.contacts.id,
                  name: schema.contacts.name,
                  title: schema.contacts.title,
                  email: schema.contacts.email,
                })
                .from(schema.contacts)
                .where(eq(schema.contacts.id, first.contactId))
            )[0] ?? null)
          : null;
    return { ...row, existing, service, sender: creator?.name || DEFAULT_SENDER, signals, contact, earlier, first };
  });
  if (!loaded) return { skipped: true, reason: "Not in a campaign any more" };
  if (loaded.existing) return { skipped: true, reason: "Already drafted" };
  const { cl, campaign, company, service, contact } = loaded;
  const stepInfo = campaign.steps[step];
  if (!stepInfo || stepInfo.channel !== "email") return { skipped: true, reason: "That step is not an email" };
  if (step === 0 && cl.status !== "planned") return { skipped: true, reason: "Removed from the campaign" };
  if (step > 0) {
    if (cl.status !== "in_sequence") return { skipped: true, reason: "The brand's emails have stopped" };
    if (!loaded.first?.sentAt) return { skipped: true, reason: "The first email has not gone out" };
  }
  const later = campaign.steps.slice(step + 1).some((x) => x.channel === "email");
  const followUp =
    step > 0 && loaded.first
      ? {
          number: campaign.steps.slice(1, step + 1).filter((x) => x.channel === "email").length,
          last: !later,
          subject: `Re: ${loaded.first.subjectTemplate.replace(/^\s*re:\s*/i, "")}`,
          earlier: loaded.earlier.filter((m) => m.sentAt).map((m) => m.bodyTemplate.replace(EMAIL_FOOTER, "").trim()),
          usedRefs: [] as string[],
        }
      : undefined;

  const audit = (tx: Parameters<Parameters<typeof withWorkspace>[2]>[0], data: Record<string, unknown>) =>
    recordAudit(tx, {
      workspaceId,
      actorType: "agent",
      actorId: "drafting",
      action: "message.drafted",
      entityType: "company",
      entityId: company.id,
      data: { campaignId: campaign.id, step, ...data },
    });

  if (!contact) {
    await withWorkspace(db, workspaceId, async (tx) => {
      await tx
        .insert(schema.messages)
        .values({
          workspaceId,
          campaignId: campaign.id,
          campaignLeadId,
          companyId: company.id,
          step,
          status: "skipped",
          model: TEMPLATE_VERSION,
          warnings: [
            step > 0
              ? "The person who got the first email is no longer in the contacts, so this follow-up was skipped."
              : "No contact we may email at this brand. Add one in Import leads, then remove and re-add the brand.",
          ],
        })
        .onConflictDoNothing();
      await audit(tx, { status: "skipped" });
    });
    return { skipped: false, status: "skipped", ai: false };
  }

  const input: DraftInput = {
    brand: company.name,
    country: company.country,
    category: company.category,
    platform: company.platform,
    researchSummary: company.researchSummary,
    findings: loaded.signals.map((s, i) => ({
      ref: `F${i + 1}`,
      signalId: s.id,
      label: s.label,
      detail: s.detail,
      sourceUrl: s.sourceUrl,
    })),
    angle: cl.angle,
    offerName: service?.name ?? campaign.offer,
    pitch: service?.pitch ?? "",
    proofPoints: service?.proofPoints ?? [],
    stepGoal: stepInfo.goal,
  };
  if (followUp) {
    const usedIds = new Set(loaded.earlier.flatMap((m) => m.citations.map((c) => c.signalId)));
    followUp.usedRefs = input.findings.filter((f) => usedIds.has(f.signalId)).map((f) => f.ref);
    input.followUp = followUp;
  }

  let draft: Draft | null = null;
  let model = TEMPLATE_VERSION;
  const extra: string[] = [];
  // The earlier emails are our own templates ({first_name} unfilled): still no personal data for the AI.
  if (gateway && input.findings.length) {
    const { system, user } = buildDraftPrompt(input);
    try {
      const answer = await gateway.complete({
        workspaceId,
        purpose: "email_draft",
        agent: "drafting",
        // Brand facts and the offer only; the person is never in the prompt (AGENTS.md rule 4).
        dataClass: "public",
        model: "bulk",
        system,
        messages: [{ role: "user", content: user }],
        maxTokens: followUp ? 600 : 900,
        jobId,
      });
      try {
        draft = checkDraft(answer.text, input);
        model = `${DRAFT_VERSION}+${answer.model}`;
      } catch (err) {
        if (!(err instanceof DraftRejected)) throw err;
        extra.push(`The AI draft was set aside (${err.message}) and the plain template used instead.`);
      }
    } catch (err) {
      if (!(err instanceof ModelCallRefused)) throw err; // busy provider: retry later
    }
  }
  draft ??= templateDraft(input, campaign.offer);

  const values = { firstName: firstNameOf(contact.name), brand: company.name, senderName: loaded.sender };
  const bodyTemplate = draft.body + EMAIL_FOOTER;
  const findings = new Map(input.findings.map((f) => [f.ref, f]));
  const citations = draft.cites.flatMap((ref) => {
    const f = findings.get(ref);
    return f ? [{ signalId: f.signalId, label: f.label, sourceUrl: f.sourceUrl }] : [];
  });
  const warnings = [...extra, ...draft.warnings];
  if (values.firstName === "there") warnings.push("No first name for this contact: the email opens with “Hi there”.");

  const written = await withWorkspace(db, workspaceId, async (tx) => {
    const [m] = await tx
      .insert(schema.messages)
      .values({
        workspaceId,
        campaignId: campaign.id,
        campaignLeadId,
        companyId: company.id,
        contactId: contact.id,
        step,
        subjectTemplate: draft.subject,
        bodyTemplate,
        subject: fillTemplate(draft.subject, values),
        body: fillTemplate(bodyTemplate, values),
        citations,
        warnings,
        model,
      })
      .onConflictDoNothing()
      .returning({ id: schema.messages.id });
    if (!m) return false;
    await tx
      .update(schema.leads)
      .set({ status: "drafted", updatedAt: new Date() })
      .where(
        and(eq(schema.leads.id, cl.leadId), inArray(schema.leads.status, ["discovered", "researched", "qualified"])),
      );
    await audit(tx, { status: "drafted", model, citations: citations.length, warnings: warnings.length });
    return true;
  });
  if (!written) return { skipped: true, reason: "Already drafted" };
  return { skipped: false, status: "drafted", ai: model !== TEMPLATE_VERSION };
}
