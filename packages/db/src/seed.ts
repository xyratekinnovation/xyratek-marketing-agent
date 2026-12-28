// Loads the fictional sample data from the mock frontend into a "Xyratek (sample)" workspace.
// Run with: pnpm db:seed. Safe to run twice: it stops if the sample workspace already exists.
// To start over locally: pnpm infra:reset, pnpm infra:up, pnpm db:migrate, pnpm db:seed.
import { eq } from "drizzle-orm";
// Fictional sample data shared with the web mock.
import { companies as sampleCompanies, otherServices, services as sampleServices } from "@xyratek/sample-data";
import { createDb, scopeToWorkspace } from "./client.js";
import { SAMPLE_WORKSPACE_ID, SAMPLE_WORKSPACE_SLUG } from "./constants.js";
import { env } from "./env.js";
import * as s from "./schema/index.js";

const CURRENCY = { IN: "INR", AE: "AED", GB: "GBP" } as const;
const PLATFORM = { Shopify: "shopify", WooCommerce: "woocommerce", Magento: "magento", Custom: "custom" } as const;
const BASIS = {
  "Legitimate interest": "legitimate_interest",
  Consent: "consent",
  "Blocked: consent required": "blocked_consent_required",
} as const;

const { db, close } = createDb(env.DATABASE_URL, { max: 1 });

try {
  const existing = await db.query.workspaces.findFirst({ where: eq(s.workspaces.slug, SAMPLE_WORKSPACE_SLUG) });
  if (existing && existing.id !== SAMPLE_WORKSPACE_ID) {
    console.warn(
      `The sample workspace was created by an older seed with id ${existing.id}. ` +
        "Run pnpm infra:reset, pnpm infra:up, pnpm db:migrate and pnpm db:seed to recreate it with the fixed id the API expects.",
    );
  } else if (existing) {
    console.warn(`Sample workspace already exists (${existing.id}); nothing to do.`);
  } else {
    // One transaction: if anything fails, nothing is left half-created.
    const { workspace, counts } = await db.transaction(async (tx) => {
      // Workspaces and users sit outside any one workspace, so they are created before switching roles.
      const [workspace] = await tx
        .insert(s.workspaces)
        .values({ id: SAMPLE_WORKSPACE_ID, name: "Xyratek (sample)", slug: SAMPLE_WORKSPACE_SLUG })
        .returning();
      const [user] = await tx
        .insert(s.users)
        .values({ email: "growth@xyratek.example", name: "Sample growth manager" })
        .onConflictDoUpdate({ target: s.users.email, set: { name: "Sample growth manager" } })
        .returning();
      await scopeToWorkspace(tx, workspace.id);

      await tx.insert(s.memberships).values({ workspaceId: workspace.id, userId: user.id, role: "admin" });

      const services = await tx
        .insert(s.services)
        .values([
          ...sampleServices.map((sv) => ({
            workspaceId: workspace.id,
            name: sv.name,
            offer: sv.offer,
            pitch: sv.icp,
            proofPoints: sv.proof,
            startingPriceInr: sv.startingAtInr,
            isLeadOffer: true,
          })),
          ...otherServices.map((name) => ({ workspaceId: workspace.id, name, isLeadOffer: false })),
        ])
        .returning();

      const icps = await tx
        .insert(s.icps)
        .values(
          services
            .filter((sv) => sv.offer)
            .map((sv) => ({
              workspaceId: workspace.id,
              serviceId: sv.id,
              name: `${sv.name}: D2C India, UAE, UK`,
              rules: (sampleServices.find((x) => x.offer === sv.offer)?.rules ?? {}) satisfies s.IcpRules,
            })),
        )
        .returning();
      const icpByOffer = new Map(icps.map((icp) => [services.find((sv) => sv.id === icp.serviceId)!.offer!, icp.id]));

      let contacts = 0;
      let signals = 0;
      for (const c of sampleCompanies) {
        const [company] = await tx
          .insert(s.companies)
          .values({
            workspaceId: workspace.id,
            name: c.name,
            domain: c.domain,
            country: c.country,
            city: c.city,
            category: c.category,
            platform: PLATFORM[c.platform],
            skuCount: c.skuCount,
            variantsPerProduct: c.variantsPerProduct,
            typicalOrderValue: c.aov,
            currency: CURRENCY[c.country],
            monthlyOrdersEstimate: c.monthlyOrders,
            employeesRange: c.employees,
            marketplaces: c.marketplaces,
            hasArViewer: c.hasAR,
            offersCod: c.cod,
            hasWhatsapp: c.whatsapp,
            source: "sample",
          })
          .returning();

        const inserted = await tx
          .insert(s.contacts)
          .values(
            c.contacts.map((p) => ({
              workspaceId: workspace.id,
              companyId: company.id,
              name: p.name,
              title: p.title,
              email: p.email,
              emailStatus: p.verified,
              lawfulBasis: BASIS[p.basis],
              basisNote: "Fictional sample data",
              source: "sample",
            })),
          )
          // Same email twice is skipped, as a real import would.
          .onConflictDoNothing()
          .returning({ id: s.contacts.id });
        contacts += inserted.length;

        await tx.insert(s.signals).values(
          c.signals.map((g) => ({
            workspaceId: workspace.id,
            companyId: company.id,
            label: g.label,
            detail: g.detail,
            sourceUrl: g.source,
            seenAt: new Date(g.seen),
            supports: g.supports,
            origin: "sample",
          })),
        );
        signals += c.signals.length;

        const [lead] = await tx
          .insert(s.leads)
          .values({
            workspaceId: workspace.id,
            companyId: company.id,
            icpId: icpByOffer.get(c.recommended),
            status: c.status,
            tier: c.tier,
            recommendedOffer: c.recommended,
          })
          .returning();

        await tx.insert(s.leadScores).values(
          (["configurator", "site3d", "automation"] as const).map((offer) => ({
            workspaceId: workspace.id,
            leadId: lead.id,
            offer,
            score: c.fit[offer],
            reasons: [],
            modelVersion: "sample",
          })),
        );
      }

      await tx.insert(s.suppressions).values({
        workspaceId: workspace.id,
        kind: "email",
        value: "optout@sample.example",
        reason: "Sample opt-out",
      });
      await tx.insert(s.auditLog).values({
        workspaceId: workspace.id,
        actorType: "system",
        actorId: "seed",
        action: "seed.completed",
        data: { companies: sampleCompanies.length },
      });
      return {
        workspace,
        counts: { services: services.length, companies: sampleCompanies.length, contacts, signals },
      };
    });

    console.warn(
      `Seeded workspace ${workspace.id}: ${counts.services} services, ${counts.companies} companies, ` +
        `${counts.contacts} contacts, ${counts.signals} signals.`,
    );
  }
} finally {
  await close();
}
