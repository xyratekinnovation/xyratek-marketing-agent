// Runs against a real PostgreSQL (DATABASE_URL). Creates a throwaway database, applies the
// migrations, checks the safety rules, then drops the database.
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, withWorkspace, type Database } from "../src/client.js";
import { env } from "../src/env.js";
import * as s from "../src/schema/index.js";

const testDbName = `xyratek_test_${Date.now()}`;
const admin = postgres(env.DATABASE_URL, { max: 1, onnotice: () => {} });
let db: Database;
let close: () => Promise<void>;
let wsA: string;
let wsB: string;

/** Drizzle wraps database errors; the PostgreSQL message is on `cause`. */
async function dbError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e) {
    const err = e as Error & { cause?: Error };
    return `${err.message} | ${err.cause?.message ?? ""}`;
  }
  return "no error";
}

beforeAll(async () => {
  await admin.unsafe(`create database ${testDbName}`);
  const url = new URL(env.DATABASE_URL);
  url.pathname = `/${testDbName}`;
  ({ db, close } = createDb(url.toString(), { max: 2 }));
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });

  const [a, b] = await db
    .insert(s.workspaces)
    .values([
      { name: "Workspace A", slug: "a" },
      { name: "Workspace B", slug: "b" },
    ])
    .returning();
  wsA = a.id;
  wsB = b.id;
  for (const [ws, domain] of [
    [wsA, "alpha.example"],
    [wsB, "beta.example"],
  ] as const) {
    await withWorkspace(db, ws, (tx) =>
      tx.insert(s.companies).values({ workspaceId: ws, name: domain, domain, country: "IN" }),
    );
  }
});

afterAll(async () => {
  await close?.();
  await admin.unsafe(`drop database if exists ${testDbName} with (force)`);
  await admin.end();
});

describe("workspace isolation", () => {
  it("shows a workspace only its own rows", async () => {
    const rows = await withWorkspace(db, wsA, (tx) => tx.select().from(s.companies));
    expect(rows.map((r) => r.domain)).toEqual(["alpha.example"]);
  });

  it("shows nothing when no workspace is set", async () => {
    const rows = await db.transaction(async (tx) => {
      await tx.execute(sql`set local role xyratek_app`);
      return tx.select().from(s.companies);
    });
    expect(rows).toHaveLength(0);
  });

  it("rejects writing into another workspace", async () => {
    expect(
      await dbError(
        withWorkspace(db, wsA, (tx) =>
          tx.insert(s.companies).values({ workspaceId: wsB, name: "sneaky", domain: "sneaky.example", country: "GB" }),
        ),
      ),
    ).toMatch(/row-level security/);
  });

  it("cannot update or delete another workspace's rows", async () => {
    const updated = await withWorkspace(db, wsA, (tx) =>
      tx.update(s.companies).set({ name: "changed" }).where(eq(s.companies.workspaceId, wsB)).returning(),
    );
    expect(updated).toHaveLength(0);
    const deleted = await withWorkspace(db, wsA, (tx) =>
      tx.delete(s.companies).where(eq(s.companies.workspaceId, wsB)).returning(),
    );
    expect(deleted).toHaveLength(0);
  });

  it("refuses an id that is not a UUID", async () => {
    expect(await dbError(withWorkspace(db, "1' or '1'='1", async () => null))).toMatch(/not a workspace id/);
  });
});

describe("data rules", () => {
  it("treats domains case-insensitively and deduplicates per workspace", async () => {
    expect(
      await dbError(
        withWorkspace(db, wsA, (tx) =>
          tx.insert(s.companies).values({ workspaceId: wsA, name: "dup", domain: "ALPHA.example", country: "IN" }),
        ),
      ),
    ).toMatch(/companies_workspace_domain/);
    // The same domain is allowed in a different workspace.
    await withWorkspace(db, wsB, (tx) =>
      tx.insert(s.companies).values({ workspaceId: wsB, name: "alpha in B", domain: "alpha.example", country: "IN" }),
    );
  });

  it("keeps lead scores between 0 and 100", async () => {
    expect(
      await dbError(
        withWorkspace(db, wsA, async (tx) => {
          const [company] = await tx.select().from(s.companies).limit(1);
          const [lead] = await tx.insert(s.leads).values({ workspaceId: wsA, companyId: company.id }).returning();
          await tx
            .insert(s.leadScores)
            .values({ workspaceId: wsA, leadId: lead.id, offer: "configurator", score: 101, modelVersion: "test" });
        }),
      ),
    ).toMatch(/lead_scores_score_range/);
  });

  it("keeps the audit log append-only, even for the database owner", async () => {
    await withWorkspace(db, wsA, (tx) =>
      tx.insert(s.auditLog).values({ workspaceId: wsA, actorType: "system", actorId: "test", action: "test.write" }),
    );
    expect(await dbError(withWorkspace(db, wsA, (tx) => tx.update(s.auditLog).set({ action: "tampered" })))).toMatch(
      /permission denied/,
    );
    expect(await dbError(db.update(s.auditLog).set({ action: "tampered" }))).toMatch(/append-only/);
    expect(await dbError(db.delete(s.auditLog))).toMatch(/append-only/);
  });

  it("stores 1024-dimension embeddings", async () => {
    const embedding = Array.from({ length: 1024 }, (_, i) => (i % 7) / 7);
    const [row] = await withWorkspace(db, wsA, (tx) =>
      tx.update(s.companies).set({ embedding }).where(eq(s.companies.domain, "alpha.example")).returning(),
    );
    expect(row.embedding).toHaveLength(1024);
  });
});
