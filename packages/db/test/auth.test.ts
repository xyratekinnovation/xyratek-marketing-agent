// Sign-in lookups (migration 0003). Needs the database from .env, migrated.
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acceptInvitations, authenticateSession, maskEmail, maySignIn } from "../src/auth.js";
import { createDb } from "../src/client.js";
import { env } from "../src/env.js";
import * as s from "../src/schema/index.js";

const { db, close } = createDb(env.DATABASE_URL, { max: 2 });
const tag = randomBytes(4).toString("hex");
const email = `invitee-${tag}@example.com`;
let workspaceId: string;
let userId: string;
const token = randomBytes(24).toString("hex");

beforeAll(async () => {
  const [ws] = await db
    .insert(s.workspaces)
    .values({ name: "Auth test", slug: `auth-test-${tag}` })
    .returning();
  workspaceId = ws!.id;
});

afterAll(async () => {
  if (userId) await db.delete(s.users).where(eq(s.users.id, userId));
  await db.delete(s.workspaces).where(eq(s.workspaces.id, workspaceId));
  await close();
});

describe("sign-in", () => {
  it("lets only invited emails sign in", async () => {
    expect(await maySignIn(db, email)).toBe(false);
    await db.insert(s.invitations).values({ workspaceId, email, role: "reviewer" });
    expect(await maySignIn(db, email)).toBe(true);
    // Emails are case-insensitive.
    expect(await maySignIn(db, email.toUpperCase())).toBe(true);
  });

  it("does not count a revoked invitation", async () => {
    const other = `revoked-${tag}@example.com`;
    await db.insert(s.invitations).values({ workspaceId, email: other, revokedAt: new Date() });
    expect(await maySignIn(db, other)).toBe(false);
  });

  it("turns the invitation into a membership at first sign-in", async () => {
    const [user] = await db.insert(s.users).values({ email, name: "Invitee" }).returning();
    userId = user!.id;
    expect(await acceptInvitations(db, userId)).toBe(1);
    // A second sign-in finds nothing new to accept.
    expect(await acceptInvitations(db, userId)).toBe(0);
    const [invite] = await db.select().from(s.invitations).where(eq(s.invitations.email, email));
    expect(invite!.acceptedAt).not.toBeNull();
  });

  it("finds the person and their role from a valid session token", async () => {
    await db.insert(s.sessions).values({ userId, token, expiresAt: new Date(Date.now() + 3600_000) });
    const who = await authenticateSession(db, token);
    expect(who).toMatchObject({ userId, email, name: "Invitee" });
    expect(who!.workspaces).toEqual([{ workspaceId, name: "Auth test", slug: `auth-test-${tag}`, role: "reviewer" }]);
  });

  it("rejects unknown and expired tokens", async () => {
    expect(await authenticateSession(db, "nope")).toBeNull();
    expect(await authenticateSession(db, "")).toBeNull();
    const expired = randomBytes(24).toString("hex");
    await db.insert(s.sessions).values({ userId, token: expired, expiresAt: new Date(Date.now() - 1000) });
    expect(await authenticateSession(db, expired)).toBeNull();
  });

  it("keeps sign-in secrets away from the app role", async () => {
    for (const table of ["sessions", "accounts", "verifications"]) {
      const attempt = db.transaction(async (tx) => {
        await tx.execute(sql`set local role xyratek_app`);
        await tx.execute(sql.raw(`select * from ${table} limit 1`));
      });
      await expect(attempt).rejects.toMatchObject({ cause: expect.objectContaining({ code: "42501" }) });
    }
  });

  it("does not let the app role call the sign-in-only functions", async () => {
    const attempt = db.transaction(async (tx) => {
      await tx.execute(sql`set local role xyratek_app`);
      await tx.execute(sql`select app_accept_invitations(${userId})`);
    });
    await expect(attempt).rejects.toMatchObject({ cause: expect.objectContaining({ code: "42501" }) });
  });
});

describe("maskEmail", () => {
  it("keeps the first letter and the domain", () => {
    expect(maskEmail("kishore@xyratek.in")).toBe("k•••@xyratek.in");
    expect(maskEmail("not-an-email")).toBe("•••");
  });
});
