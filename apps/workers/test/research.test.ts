// The research agent: redaction, the grounding check, and a full run against the database with a fake
// website and a fake model (no network, no API key).
import { randomBytes } from "node:crypto";
import { type CallRecord, ModelGateway, type Provider, type ProviderRequest } from "@xyratek/ai";
import { createDb, schema } from "@xyratek/db";
import { Queue } from "bullmq";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { redis } from "../src/connections.js";
import type { Fetcher } from "../src/crawler/fetch.js";
import { env } from "../src/env.js";
import { researchCompany } from "../src/jobs/research-company.js";
import { researchSweep } from "../src/jobs/research-sweep.js";
import { redact } from "../src/research/pages.js";
import { buildPrompt, checkAnswer } from "../src/research/prompt.js";

describe("redact", () => {
  it("removes emails and phone numbers but keeps prices and years", () => {
    expect(redact("Write to asha.rao@oak.example or call +91 98765 43210. Sofas from ₹45,000 since 2019.")).toBe(
      "Write to [email removed] or call [phone removed]. Sofas from ₹45,000 since 2019.",
    );
  });
});

describe("checkAnswer", () => {
  const pages = [
    { url: "https://oak.example/", text: "home" },
    { url: "https://oak.example/pages/about", text: "about" },
  ];
  it("keeps findings that cite a page read, drops the rest, and filters services", () => {
    const text =
      "```json\n" +
      JSON.stringify({
        summary: "Oak sells handmade sofas online across India through its own Shopify store.",
        category: "Furniture",
        findings: [
          {
            label: "Sofas in 14 fabrics",
            detail: "Each sofa comes in 14 fabrics.",
            source: "https://oak.example",
            supports: ["configurator", "teleport"],
          },
          { label: "Invented fact", detail: "x", source: "https://elsewhere.example/", supports: [] },
          { label: "x", source: "https://oak.example/" },
        ],
      }) +
      "\n```";
    const r = checkAnswer(text, pages, ["configurator", "site3d", "automation"]);
    expect(r.findings).toEqual([
      {
        label: "Sofas in 14 fabrics",
        detail: "Each sofa comes in 14 fabrics.",
        sourceUrl: "https://oak.example/",
        supports: ["configurator"],
      },
    ]);
    expect(r.dropped).toBe(2);
    expect(r.category).toBe("Furniture");
  });

  it("refuses an answer with no usable summary", () => {
    expect(() => checkAnswer("I cannot help with that.", pages, [])).toThrow();
  });

  it("builds a prompt with the offers and the pages", () => {
    const { system, user } = buildPrompt(
      { name: "Oak", domain: "oak.example", country: "IN", platform: "Shopify", facts: ["Runs on Shopify"] },
      [{ offer: "configurator", name: "3D product configurator", pitch: "See it in 3D." }],
      pages,
    );
    expect(system).toMatch(/configurator: 3D product configurator/);
    expect(system).toMatch(/Never include the names, emails or phone numbers of people/);
    expect(user).toMatch(/--- Page 2: https:\/\/oak\.example\/pages\/about/);
  });
});

const { db, close } = createDb(env.DATABASE_URL, { max: 2 });
const connection = redis();
const tag = randomBytes(4).toString("hex");
const queue = new Queue(`research-test-${tag}`, { connection, prefix: "xyratek-test" });
let workspaceId = "";
let companyId = "";
let otherId = "";

const site: Fetcher = {
  async get(url) {
    const u = new URL(url);
    const pages: Record<string, string> = {
      "/robots.txt": "User-agent: *\nAllow: /",
      "/": '<html><body><h1>Oak & Weave</h1><p>Handmade sofas in 14 fabrics. Email hello@oakweave.example</p><a href="/pages/about">About</a><a href="/products/linen-sofa">Sofa</a></body></html>',
      "/pages/about":
        "<html><body><p>We started in Bengaluru in 2019 and ship across India. Call 98765 43210.</p></body></html>",
      "/products/linen-sofa": "<html><body><p>Linen sofa, 14 fabrics, 4 leg finishes, from ₹45,000.</p></body></html>",
    };
    const body = pages[u.pathname];
    return {
      url: u.toString(),
      status: body ? 200 : 404,
      contentType: u.pathname === "/robots.txt" ? "text/plain" : "text/html",
      body: body ?? "",
      headers: {},
    };
  },
};

function fakeGateway(answer: object | null) {
  const prompts: ProviderRequest[] = [];
  const records: CallRecord[] = [];
  const provider: Provider = {
    name: "gemini",
    trainsOnInputs: true,
    free: true,
    complete: async (req) => {
      prompts.push(req);
      return {
        text: JSON.stringify(answer),
        stopReason: "stop",
        usage: { inputTokens: 900, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 },
      };
    },
  };
  const gateway = new ModelGateway({
    providers: answer ? { gemini: provider } : {},
    store: { record: async (r) => void records.push(r), monthToDateMicroUsd: async () => 0 },
    monthlyBudgetUsd: 5,
  });
  return { gateway, prompts, records };
}

beforeAll(async () => {
  const [w] = await db
    .insert(schema.workspaces)
    .values({ name: "Research test", slug: `research-test-${tag}` })
    .returning();
  workspaceId = w!.id;
  await db.insert(schema.services).values({
    workspaceId,
    name: "3D product configurator",
    offer: "configurator",
    pitch: "See it in 3D.",
    isLeadOffer: true,
  });
  const [c] = await db
    .insert(schema.companies)
    .values({
      workspaceId,
      name: "Oak & Weave",
      domain: "oakweave.example",
      country: "IN",
      platform: "shopify",
      crawlStatus: "ok",
      crawledAt: new Date(),
    })
    .returning();
  companyId = c!.id;
  const [o] = await db
    .insert(schema.companies)
    .values({
      workspaceId,
      name: "Not read",
      domain: "notread.example",
      country: "IN",
      crawlStatus: "unreachable",
      crawledAt: new Date(),
    })
    .returning();
  otherId = o!.id;
  await db.insert(schema.leads).values({ workspaceId, companyId, status: "discovered" });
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

describe("research sweep", () => {
  it("queues brands read successfully and not yet researched", async () => {
    await researchSweep(db, queue, { perSweep: 500 });
    const queued = (await queue.getJobs(["waiting"])).map((j) => j.data.companyId);
    expect(queued).toContain(companyId);
    expect(queued).not.toContain(otherId);
  });
});

describe("research company", () => {
  it("researches from public pages without emails or phones, saves cited findings, moves the lead on", async () => {
    const { gateway, prompts, records } = fakeGateway({
      summary: "Oak & Weave sells handmade sofas in 14 fabrics across India from its own store.",
      category: "Furniture",
      findings: [
        {
          label: "Sofas in 14 fabrics and 4 leg finishes",
          detail: "The product page lists 14 fabrics.",
          source: "https://oakweave.example/products/linen-sofa",
          supports: ["configurator"],
        },
        { label: "Made up", detail: "Not on any page.", source: "https://news.example/story", supports: [] },
      ],
    });
    const r = await researchCompany(db, gateway, site, { workspaceId, companyId }, "job-1", 0);
    expect(r).toEqual({ skipped: false, status: "ok", findings: 1 });

    const sent = prompts[0]!.messages[0]!.content;
    expect(sent).toMatch(/Handmade sofas in 14 fabrics/);
    expect(sent).not.toMatch(/hello@oakweave/);
    expect(sent).not.toMatch(/98765/);
    expect(records[0]).toMatchObject({
      dataClass: "public",
      purpose: "company_research",
      agent: "research",
      status: "ok",
      jobId: "job-1",
    });

    const [c] = await db.select().from(schema.companies).where(eq(schema.companies.id, companyId));
    expect(c).toMatchObject({ researchStatus: "ok", researchModel: "gemini-3.1-flash-lite", category: "Furniture" });
    expect(c!.researchSummary).toMatch(/handmade sofas/);
    const signals = await db
      .select()
      .from(schema.signals)
      .where(and(eq(schema.signals.companyId, companyId), eq(schema.signals.origin, "research")));
    expect(signals.map((s) => s.sourceUrl)).toEqual(["https://oakweave.example/products/linen-sofa"]);
    const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.companyId, companyId));
    expect(lead!.status).toBe("researched");
  });

  it("records a refusal when no AI is configured, without touching the research", async () => {
    const { gateway } = fakeGateway(null);
    expect(await researchCompany(db, gateway, site, { workspaceId, companyId }, undefined, 0)).toMatchObject({
      status: "refused",
    });
    const [c] = await db.select().from(schema.companies).where(eq(schema.companies.id, companyId));
    expect(c).toMatchObject({ researchStatus: "refused" });
    expect(c!.researchSummary).toMatch(/handmade sofas/); // the earlier research stays
    const audit = await db
      .select()
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.workspaceId, workspaceId), eq(schema.auditLog.action, "company.researched")));
    expect(audit.map((a) => a.data.status).sort()).toEqual(["ok", "refused"]);
  });
});
