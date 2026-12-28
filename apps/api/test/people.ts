// Test people with real sessions, in a throwaway workspace (deleted afterwards, with everything in it).
import { randomBytes } from "node:crypto";
import { createDb, type Role, SAMPLE_WORKSPACE_ID, schema } from "@xyratek/db";
import { inArray, sql } from "drizzle-orm";
import { env } from "../src/env.js";

export interface Person {
  userId: string;
  email: string;
  token: string;
}

export async function createPeople() {
  const { db, close } = createDb(env.DATABASE_URL, { max: 1 });
  const tag = randomBytes(4).toString("hex");
  const [workspace] = await db
    .insert(schema.workspaces)
    .values({ name: "API test", slug: `api-test-${tag}` })
    .returning();
  const userIds: string[] = [];

  async function person(name: string, memberships: [string, Role][]): Promise<Person> {
    const email = `${name}-${tag}@example.com`;
    const [user] = await db.insert(schema.users).values({ email, name }).returning();
    userIds.push(user!.id);
    for (const [workspaceId, role] of memberships) {
      await db.insert(schema.memberships).values({ workspaceId, userId: user!.id, role });
    }
    const token = randomBytes(24).toString("hex");
    await db.insert(schema.sessions).values({ userId: user!.id, token, expiresAt: new Date(Date.now() + 3600_000) });
    return { userId: user!.id, email, token };
  }

  const people = {
    workspaceId: workspace!.id,
    admin: await person("admin", [[workspace!.id, "admin"]]),
    growthManager: await person("growth", [[workspace!.id, "growth_manager"]]),
    reviewer: await person("reviewer", [[workspace!.id, "reviewer"]]),
    viewer: await person("viewer", [[workspace!.id, "viewer"]]),
    sampleViewer: await person("sample", [[SAMPLE_WORKSPACE_ID, "viewer"]]),
    /** Signed in, but a member of no workspace. */
    outsider: await person("outsider", []),
    db,
    async cleanUp() {
      await db.delete(schema.users).where(inArray(schema.users.id, userIds));
      // The audit log is append-only, even for the owner, so a workspace with entries cannot be deleted.
      // Test-only: switch the trigger off for this one delete, inside a transaction so it is never left off.
      await db.transaction(async (tx) => {
        await tx.execute(sql`ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_or_delete`);
        await tx.delete(schema.workspaces).where(inArray(schema.workspaces.id, [workspace!.id]));
        await tx.execute(sql`ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update_or_delete`);
      });
      await close();
    },
  };
  return people;
}

export type People = Awaited<ReturnType<typeof createPeople>>;
