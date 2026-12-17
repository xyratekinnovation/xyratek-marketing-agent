// Sign-in helpers shared by the web app (which runs Better Auth), the API and the invite command.
// Cross-workspace answers come from the narrow SQL functions in migration 0003, never from
// reading workspace tables directly.
import { sql } from "drizzle-orm";
import type { Database } from "./client.js";

export const ROLES = ["admin", "growth_manager", "reviewer", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  growth_manager: "Growth manager",
  reviewer: "Reviewer",
  viewer: "Viewer",
};

export interface WorkspaceAccess {
  workspaceId: string;
  name: string;
  slug: string;
  role: Role;
}

export interface SignedInUser {
  userId: string;
  email: string;
  name: string;
  image: string | null;
  workspaces: WorkspaceAccess[];
}

/**
 * The person behind a session token and their workspaces, or null if the token is unknown or expired.
 * Runs as the app role, which may call the lookup functions but cannot read the sessions table.
 */
export async function authenticateSession(db: Database, token: string): Promise<SignedInUser | null> {
  if (!token || token.length > 512) return null;
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role xyratek_app`);
    const [user] = await tx.execute<{ user_id: string; email: string; name: string; image: string | null }>(
      sql`select * from app_session_user(${token})`,
    );
    if (!user) return null;
    const rows = await tx.execute<{ workspace_id: string; workspace_name: string; workspace_slug: string; role: Role }>(
      sql`select * from app_user_workspaces(${user.user_id})`,
    );
    return {
      userId: user.user_id,
      email: user.email,
      name: user.name,
      image: user.image,
      workspaces: rows.map((r) => ({
        workspaceId: r.workspace_id,
        name: r.workspace_name,
        slug: r.workspace_slug,
        role: r.role,
      })),
    };
  });
}

/** Whether this email may sign in: invited, or already a member. Used by the auth server before creating a user. */
export async function maySignIn(db: Database, email: string): Promise<boolean> {
  const [row] = await db.execute<{ allowed: boolean }>(sql`select app_may_sign_in(${email}) as allowed`);
  return row?.allowed === true;
}

/** Turns a person's open invitations into memberships. Used by the auth server at each sign-in. */
export async function acceptInvitations(db: Database, userId: string): Promise<number> {
  const [row] = await db.execute<{ accepted: number }>(sql`select app_accept_invitations(${userId}) as accepted`);
  return Number(row?.accepted ?? 0);
}

/** "kishore@xyratek.in" becomes "k•••@xyratek.in". For people whose role may not see contact details. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}
