// Needs the database from .env, migrated and seeded (pnpm db:migrate && pnpm db:seed).
import { createDb, SAMPLE_WORKSPACE_ID, schema } from "@xyratek/db";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DbCallStore } from "../src/index.js";
import { env } from "./env.js";

const { db, close } = createDb(env.DATABASE_URL, { max: 2 });
const store = new DbCallStore(db);

// A throwaway workspace, so test spend never lands in the sample workspace. Deleting it removes its records.
let workspaceId: string;
beforeAll(async () => {
  const [ws] = await db
    .insert(schema.workspaces)
    .values({ name: "Store test", slug: `store-test-${Date.now()}` })
    .returning();
  workspaceId = ws!.id;
});
afterAll(async () => {
  if (workspaceId) await db.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
  await close();
});

const record = {
  purpose: "store_test",
  provider: "anthropic" as const,
  model: "claude-haiku-5-5",
  dataClass: "public" as const,
  status: "ok" as const,
  usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
  costMicroUsd: 1234,
};

describe("DbCallStore", () => {
  it("records a call and adds it to the month's spend", async () => {
    expect(await store.monthToDateMicroUsd(workspaceId)).toBe(0);
    await store.record({ ...record, workspaceId });
    await store.record({ ...record, workspaceId });
    expect(await store.monthToDateMicroUsd(workspaceId)).toBe(2468);
  });

  it("keeps each workspace's spend separate", async () => {
    // The sample workspace cannot see the throwaway workspace's records.
    const sample = await store.monthToDateMicroUsd(SAMPLE_WORKSPACE_ID);
    await store.record({ ...record, workspaceId });
    expect(await store.monthToDateMicroUsd(SAMPLE_WORKSPACE_ID)).toBe(sample);
  });

  it("does not let the app change or delete cost records", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`set local role xyratek_app`);
        await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`);
        await tx.execute(sql`delete from model_calls`);
      }),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringContaining("permission denied") }),
    });
  });
});
