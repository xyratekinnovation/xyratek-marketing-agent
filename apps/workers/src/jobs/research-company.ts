// Researches one brand: reads its public pages, asks the "bulk" model (free Gemini) for a summary and
// cited findings, keeps only findings that cite a page it read, and saves them. Leads move from
// Discovered to Researched. Public data only: emails and phone numbers are removed before the call.
import { ModelCallRefused, type ModelGateway } from "@xyratek/ai";
import { recordAudit, schema, withWorkspace, type Database } from "@xyratek/db";
import { and, eq, inArray } from "drizzle-orm";
import type { Fetcher } from "../crawler/fetch.js";
import type { JobTypes } from "../queues.js";
import { readPages } from "../research/pages.js";
import { buildPrompt, checkAnswer, type Offer } from "../research/prompt.js";

const PLATFORM = {
  shopify: "Shopify",
  woocommerce: "WooCommerce",
  magento: "Magento",
  custom: "custom-built",
  unknown: "unknown",
};

export async function researchCompany(
  db: Database,
  gateway: ModelGateway,
  fetcher: Fetcher,
  { workspaceId, companyId }: JobTypes["research-company"]["data"],
  jobId?: string,
  pauseMs?: number,
): Promise<JobTypes["research-company"]["result"]> {
  const loaded = await withWorkspace(db, workspaceId, async (tx) => {
    const [company] = await tx.select().from(schema.companies).where(eq(schema.companies.id, companyId));
    const offers = await tx
      .select({ offer: schema.services.offer, name: schema.services.name, pitch: schema.services.pitch })
      .from(schema.services)
      .where(and(eq(schema.services.active, true), eq(schema.services.isLeadOffer, true)));
    const crawled = await tx
      .select({ label: schema.signals.label })
      .from(schema.signals)
      .where(and(eq(schema.signals.companyId, companyId), eq(schema.signals.origin, "crawler")));
    return { company, offers: offers.filter((o): o is typeof o & { offer: Offer } => o.offer != null), crawled };
  });
  const c = loaded.company;
  if (!c) return { skipped: true, reason: "The brand no longer exists" };

  const save = async (
    status: "ok" | "no_pages" | "refused" | "error",
    extra: Partial<typeof schema.companies.$inferInsert> = {},
    audit: Record<string, unknown> = {},
  ) =>
    withWorkspace(db, workspaceId, async (tx) => {
      await tx
        .update(schema.companies)
        .set({ researchedAt: new Date(), researchStatus: status, updatedAt: new Date(), ...extra })
        .where(eq(schema.companies.id, companyId));
      await recordAudit(tx, {
        workspaceId,
        actorType: "agent",
        actorId: "research",
        action: "company.researched",
        entityType: "company",
        entityId: companyId,
        data: { status, ...audit },
      });
    });

  const pages = await readPages(c.domain, fetcher, pauseMs);
  if (!pages.length) {
    await save("no_pages");
    return { skipped: false, status: "no_pages", findings: 0 };
  }

  const { system, user } = buildPrompt(
    {
      name: c.name,
      domain: c.domain,
      country: c.country,
      platform: PLATFORM[c.platform],
      facts: loaded.crawled.map((s) => s.label),
    },
    loaded.offers,
    pages,
  );
  let answer;
  try {
    answer = await gateway.complete({
      workspaceId,
      purpose: "company_research",
      agent: "research",
      // Public page text with emails and phone numbers removed (AGENTS.md rule 4).
      dataClass: "public",
      model: "bulk",
      system,
      messages: [{ role: "user", content: user }],
      maxTokens: 1200,
      jobId,
    });
  } catch (err) {
    if (err instanceof ModelCallRefused) {
      await save("refused", {}, { reason: err.reason });
      return { skipped: false, status: "refused", findings: 0 };
    }
    throw err; // busy or failing provider: BullMQ retries later
  }

  let research;
  try {
    research = checkAnswer(
      answer.text,
      pages,
      loaded.offers.map((o) => o.offer),
    );
  } catch {
    await save("error", {}, { reason: "unreadable_answer", model: answer.model });
    return { skipped: false, status: "error", findings: 0 };
  }

  await withWorkspace(db, workspaceId, async (tx) => {
    await tx
      .update(schema.companies)
      .set({
        researchSummary: research.summary,
        researchedAt: new Date(),
        researchStatus: "ok",
        researchModel: answer.model,
        updatedAt: new Date(),
        ...(c.category ? {} : research.category ? { category: research.category } : {}),
      })
      .where(eq(schema.companies.id, companyId));
    await tx
      .delete(schema.signals)
      .where(and(eq(schema.signals.companyId, companyId), eq(schema.signals.origin, "research")));
    if (research.findings.length) {
      await tx
        .insert(schema.signals)
        .values(
          research.findings.map((f) => ({ ...f, workspaceId, companyId, seenAt: new Date(), origin: "research" })),
        );
    }
    await tx
      .update(schema.leads)
      .set({ status: "researched", updatedAt: new Date() })
      .where(and(eq(schema.leads.companyId, companyId), inArray(schema.leads.status, ["discovered"])));
    await recordAudit(tx, {
      workspaceId,
      actorType: "agent",
      actorId: "research",
      action: "company.researched",
      entityType: "company",
      entityId: companyId,
      data: {
        status: "ok",
        findings: research.findings.length,
        dropped: research.dropped,
        pages: pages.length,
        model: answer.model,
      },
    });
  });
  return { skipped: false, status: "ok", findings: research.findings.length };
}
