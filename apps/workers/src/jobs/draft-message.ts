// The drafting agent: writes one email for one brand in a campaign. The AI ("bulk", free Gemini) writes a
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
import { and, desc, eq, inArray, sql } from "drizzle-orm";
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
    const contact = await pickContact(tx, row.company.id);
    return { ...row, existing, service, sender: creator?.name || DEFAULT_SENDER, signals, contact };
  });
  if (!loaded) return { skipped: true, reason: "Not in a campaign any more" };
  if (loaded.existing) return { skipped: true, reason: "Already drafted" };
  const { cl, campaign, company, service, contact } = loaded;
  if (cl.status !== "planned") return { skipped: true, reason: "Removed from the campaign" };
  const stepInfo = campaign.steps[step];
  if (!stepInfo || stepInfo.channel !== "email") return { skipped: true, reason: "That step is not an email" };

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
            "No contact we may email at this brand. Add one in Import leads, then remove and re-add the brand.",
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

  let draft: Draft | null = null;
  let model = TEMPLATE_VERSION;
  const extra: string[] = [];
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
        maxTokens: 900,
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
