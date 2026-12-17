// Invites a person to a workspace, creating the workspace if needed. Used to add the first admin;
// after that, admins invite people from Settings, Team and roles.
//
//   pnpm invite <email> <role> [--workspace <slug>] [--name "<workspace name>"]
//   role: admin | growth_manager | reviewer | viewer
//
// On the server (docs/deploy.md):
//   docker compose ... run --rm --no-deps api node node_modules/@xyratek/db/dist/invite.js <email> admin
import { parseArgs } from "node:util";
import { and, eq, isNull, sql } from "drizzle-orm";
import { ROLES, type Role } from "./auth.js";
import { createDb } from "./client.js";
import { env } from "./env.js";
import * as s from "./schema/index.js";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    workspace: { type: "string", default: "xyratek" },
    name: { type: "string", default: "Xyratek Innovation" },
  },
});
const [email, role] = positionals;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
if (!email || !EMAIL.test(email) || !role || !ROLES.includes(role as Role)) {
  console.error(`Usage: pnpm invite <email> <${ROLES.join("|")}> [--workspace <slug>] [--name "<workspace name>"]`);
  process.exit(1);
}

const { db, close } = createDb(env.DATABASE_URL, { max: 1 });
try {
  await db.transaction(async (tx) => {
    await tx
      .insert(s.workspaces)
      .values({ name: values.name!, slug: values.workspace! })
      .onConflictDoNothing({ target: s.workspaces.slug });
    const [workspace] = await tx.select().from(s.workspaces).where(eq(s.workspaces.slug, values.workspace!));
    // Replace any open invitation for this person, so the role given now is the one that applies.
    await tx
      .update(s.invitations)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(s.invitations.workspaceId, workspace!.id),
          eq(s.invitations.email, email),
          isNull(s.invitations.acceptedAt),
          isNull(s.invitations.revokedAt),
        ),
      );
    await tx.insert(s.invitations).values({ workspaceId: workspace!.id, email, role: role as Role });
    console.warn(
      `Invited ${email} as ${role} to "${workspace!.name}" (${workspace!.slug}). They can now sign in with Google.`,
    );
  });
} finally {
  await close();
}
