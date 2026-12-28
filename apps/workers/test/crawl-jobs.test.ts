// The crawl jobs against the database (from .env) and Valkey: which brands the sweep queues, and what a
// crawl saves. A fake website stands in for the internet.
import { randomBytes } from "node:crypto";
import { createDb, schema } from "@xyratek/db";
import { Queue } from "bullmq";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { redis } from "../src/connections.js";
import type { Fetcher } from "../src/crawler/fetch.js";
import { env } from "../src/env.js";
import { crawlCompany } from "../src/jobs/crawl-company.js";
import { crawlSweep } from "../src/jobs/crawl-sweep.js";

const { db, close } = createDb(env.DATABASE_URL, { max: 2 });
const connection = redis();
const tag = randomBytes(4).toString("hex");
const queue = new Queue(`crawl-test-${tag}`, { connection, prefix: "xyratek-test" });
let workspaceId = "";
const ids: Record<string, string> = {};

beforeAll(async () => {
  const [w] = await db
    .insert(schema.workspaces)
    .values({ name: "Crawl test", slug: `crawl-test-${tag}` })
    .returning();
  workspaceId = w!.id;
  const add = async (key: string, domain: string, extra: Partial<typeof schema.companies.$inferInsert> = {}) => {
    const [c] = await db
      .insert(schema.companies)
      .values({ workspaceId, name: key, domain, country: "IN", ...extra })
      .returning();
    ids[key] = c!.id;
  };
  await add("never", "never.example");
  await add("requested", "requested.example", { crawledAt: new Date(), crawlRequestedAt: new Date() });
  await add("fresh", "fresh.example", { crawledAt: new Date() });
  await add("stale", "stale.example", { crawledAt: new Date(Date.now() - 40 * 86_400_000) });
  await add("blocked", "blocked.example");
  await add("sample", "sample.example", { source: "sample" });
  await db
    .insert(schema.suppressions)
    .values({ workspaceId, kind: "domain", value: "blocked.example", reason: "test" });
  await db.insert(schema.signals).values({
    workspaceId,
    companyId: ids.never!,
    label: "Raised seed funding",
    sourceUrl: "https://news.example/a",
    seenAt: new Date(),
    origin: "research",
  });
});

afterAll(async () => {
  await queue.obliterate({ force: true });
  await queue.close();
  await connection.quit();
  await db.transaction(async (tx) => {
    await tx.execute(sql`ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_or_delete`);
    await tx.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
    await tx.execute(sql`ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_or_delete`);
  });
  await close();
});

describe("crawl sweep", () => {
  it("queues requested, never-read and stale brands; skips fresh, do-not-contact and sample ones", async () => {
    const result = await crawlSweep(db, queue, { perSweep: 500, refreshDays: 30 });
    const jobs = (await queue.getJobs(["waiting", "delayed", "prioritized"])).filter(
      (j) => j.data.workspaceId === workspaceId,
    );
    const queued = jobs.map((j) => j.data.companyId);
    expect(result.queued).toBeGreaterThanOrEqual(3);
    expect(new Set(queued)).toEqual(new Set([ids.requested, ids.never, ids.stale]));
  });

  it("does not queue a brand twice while it waits", async () => {
    await crawlSweep(db, queue, { perSweep: 500, refreshDays: 30 });
    const jobs = (await queue.getJobs(["waiting"])).filter((j) => j.data.companyId === ids.never);
    expect(jobs).toHaveLength(1);
  });
});

describe("crawl company", () => {
  const site: Fetcher = {
    async get(url) {
      const u = new URL(url);
      const pages: Record<string, [string, string]> = {
        "/robots.txt": ["text/plain", "User-agent: *\nAllow: /"],
        "/": [
          "text/html",
          '<script src="//cdn.shopify.com/x.js"></script><script>Shopify.currency = {"active":"INR"};</script><a href="https://www.flipkart.com/oak">Flipkart</a>',
        ],
        "/products.json": [
          "application/json",
          JSON.stringify({ products: [{ variants: [{ price: "30000" }, {}, {}, {}, {}] }] }),
        ],
      };
      const hit = pages[u.pathname];
      return {
        url: u.toString(),
        status: hit ? 200 : 404,
        contentType: hit?.[0] ?? "text/html",
        body: hit?.[1] ?? "",
        headers: {},
      };
    },
  };

  it("saves facts and its own signals, keeping other signals, and records the crawl", async () => {
    const first = await crawlCompany(db, site, { workspaceId, companyId: ids.never! }, 0);
    expect(first).toEqual({ skipped: false, status: "ok", signals: 4 });
    const again = await crawlCompany(db, site, { workspaceId, companyId: ids.never! }, 0);
    expect(again).toMatchObject({ signals: 4 });

    const [c] = await db.select().from(schema.companies).where(eq(schema.companies.id, ids.never!));
    expect(c).toMatchObject({
      platform: "shopify",
      skuCount: 1,
      variantsPerProduct: 5,
      typicalOrderValue: 30000,
      currency: "INR",
      marketplaces: ["Flipkart"],
      hasArViewer: false,
      crawlStatus: "ok",
      crawlRequestedAt: null,
    });
    expect(c!.crawledAt).toBeInstanceOf(Date);

    const signals = await db.select().from(schema.signals).where(eq(schema.signals.companyId, ids.never!));
    expect(signals.filter((s) => s.origin === "crawler")).toHaveLength(4); // replaced, not doubled
    expect(signals.find((s) => s.origin === "research")?.label).toBe("Raised seed funding");

    const audit = await db
      .select()
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.workspaceId, workspaceId), eq(schema.auditLog.action, "company.crawled")));
    expect(audit).toHaveLength(2);
    expect(audit[0]).toMatchObject({ actorType: "agent", actorId: "crawler", data: { status: "ok", signals: 4 } });
  });

  it("records a failed crawl without touching facts or signals", async () => {
    const down: Fetcher = {
      get: async () => {
        throw new Error("ECONNREFUSED");
      },
    };
    expect(await crawlCompany(db, down, { workspaceId, companyId: ids.stale! }, 0)).toMatchObject({
      status: "unreachable",
    });
    const [c] = await db.select().from(schema.companies).where(eq(schema.companies.id, ids.stale!));
    expect(c).toMatchObject({ crawlStatus: "unreachable", platform: "unknown" });
  });
});
