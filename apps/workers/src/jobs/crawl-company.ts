// Crawls one brand's website and saves what it found: company facts, and signals marked origin "crawler"
// (replacing the crawler's earlier signals, never anyone else's). Facts only, never page text.
import { recordAudit, schema, withWorkspace, type Database } from "@xyratek/db";
import { and, eq } from "drizzle-orm";
import { type CrawlFindings, crawlSite } from "../crawler/crawl.js";
import type { Fetcher } from "../crawler/fetch.js";
import type { JobTypes } from "../queues.js";

type Offer = "configurator" | "site3d" | "automation";
const PLATFORM_WORDS = { shopify: "Shopify", woocommerce: "WooCommerce", magento: "Magento" } as const;
const SYMBOL: Record<string, string> = { INR: "₹", GBP: "£", AED: "AED ", USD: "$", EUR: "€" };

/** The signals a crawl supports, in plain words, each with the page it came from. */
export function signalsFrom(
  f: CrawlFindings,
): { label: string; detail: string; sourceUrl: string; supports: Offer[] }[] {
  if (f.status !== "ok" || !f.homeUrl) return [];
  const out: { label: string; detail: string; sourceUrl: string; supports: Offer[] }[] = [];
  const home = f.homeUrl;
  if (f.platform in PLATFORM_WORDS) {
    const name = PLATFORM_WORDS[f.platform as keyof typeof PLATFORM_WORDS];
    out.push({
      label: `Runs on ${name}`,
      detail: `The storefront's code identifies ${name}.`,
      sourceUrl: home,
      supports: ["configurator", "automation"],
    });
  }
  const c = f.catalogue;
  if (c && c.products > 0) {
    const count = `${c.products}${c.more ? "+" : ""} products`;
    const variants = c.variantsPerProduct ? `, about ${c.variantsPerProduct} variants each` : "";
    const price =
      c.medianPrice && f.currency
        ? `; typical product price ${SYMBOL[f.currency] ?? `${f.currency} `}${c.medianPrice.toLocaleString("en-IN")}`
        : "";
    out.push({
      label: `${count}${variants}`,
      detail: `Read from the store's public product list${price}.`,
      sourceUrl: c.source,
      supports: (c.variantsPerProduct ?? 0) >= 4 ? ["configurator"] : [],
    });
  }
  if (f.hasArViewer === false) {
    out.push({
      label: "No 3D or AR viewer found",
      detail: "The pages read show photos only; no 3D model viewer or AR button was found.",
      sourceUrl: home,
      supports: ["configurator", "site3d"],
    });
  } else if (f.hasArViewer) {
    out.push({
      label: "Already has a 3D or AR viewer",
      detail: "A 3D model viewer or AR feature was found on the pages read.",
      sourceUrl: home,
      supports: [],
    });
  }
  if (f.marketplaces.length) {
    out.push({
      label: `Sells on ${f.marketplaces.join(", ")}`,
      detail: "The site links to its marketplace listings.",
      sourceUrl: home,
      supports: ["automation"],
    });
  }
  if (f.hasWhatsapp)
    out.push({
      label: "WhatsApp chat button",
      detail: "The site links to WhatsApp chat.",
      sourceUrl: home,
      supports: ["automation"],
    });
  if (f.offersCod)
    out.push({
      label: "Offers cash on delivery",
      detail: "The site mentions cash on delivery.",
      sourceUrl: home,
      supports: ["automation"],
    });
  return out;
}

export async function crawlCompany(
  db: Database,
  fetcher: Fetcher,
  { workspaceId, companyId }: JobTypes["crawl-company"]["data"],
  pauseMs?: number,
): Promise<JobTypes["crawl-company"]["result"]> {
  const [company] = await withWorkspace(db, workspaceId, (tx) =>
    tx
      .select({ domain: schema.companies.domain, marketplaces: schema.companies.marketplaces })
      .from(schema.companies)
      .where(eq(schema.companies.id, companyId)),
  );
  if (!company) return { skipped: true, reason: "The brand no longer exists" };

  const f = await crawlSite(company.domain, fetcher, pauseMs);
  const signals = signalsFrom(f);
  const now = new Date();

  await withWorkspace(db, workspaceId, async (tx) => {
    const ok = f.status === "ok";
    const c = f.catalogue;
    await tx
      .update(schema.companies)
      .set({
        crawledAt: now,
        crawlStatus: f.status,
        crawlNote: f.note,
        crawlRequestedAt: null,
        updatedAt: now,
        ...(ok && f.platform !== "unknown" ? { platform: f.platform } : {}),
        ...(ok ? { hasWhatsapp: f.hasWhatsapp, offersCod: f.offersCod, hasArViewer: f.hasArViewer } : {}),
        ...(ok && f.marketplaces.length
          ? { marketplaces: [...new Set([...company.marketplaces, ...f.marketplaces])] }
          : {}),
        ...(ok && c?.products ? { skuCount: c.products } : {}),
        ...(ok && c?.variantsPerProduct ? { variantsPerProduct: c.variantsPerProduct } : {}),
        // The median product price stands in for order value until real order data exists.
        ...(ok && c?.medianPrice && f.currency ? { typicalOrderValue: c.medianPrice, currency: f.currency } : {}),
      })
      .where(eq(schema.companies.id, companyId));
    if (ok) {
      await tx
        .delete(schema.signals)
        .where(and(eq(schema.signals.companyId, companyId), eq(schema.signals.origin, "crawler")));
      if (signals.length) {
        await tx
          .insert(schema.signals)
          .values(signals.map((s) => ({ ...s, workspaceId, companyId, seenAt: now, origin: "crawler" })));
      }
    }
    await recordAudit(tx, {
      workspaceId,
      actorType: "agent",
      actorId: "crawler",
      action: "company.crawled",
      entityType: "company",
      entityId: companyId,
      data: { status: f.status, signals: signals.length },
    });
  });
  return { skipped: false, status: f.status, signals: signals.length };
}
