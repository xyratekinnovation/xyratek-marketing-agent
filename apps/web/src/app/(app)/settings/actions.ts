"use server";

import type { ApiRole } from "@xyratek/api-client";
import { revalidatePath } from "next/cache";
import { type ActionResult, teamApi } from "@/lib/api";

// Team changes from Settings. The API checks the caller is an admin; these only pass the request on.

const ROLES: ApiRole[] = ["admin", "growth_manager", "reviewer", "viewer"];
const asRole = (value: unknown): ApiRole | null => (ROLES.includes(value as ApiRole) ? (value as ApiRole) : null);

async function done(result: Promise<ActionResult>) {
  const r = await result;
  if (!r.error) revalidatePath("/settings");
  return r;
}

export async function inviteAction(_: ActionResult, form: FormData): Promise<ActionResult> {
  const email = String(form.get("email") ?? "").trim();
  const role = asRole(form.get("role"));
  if (!email) return { error: "Enter an email address." };
  if (!role) return { error: "Choose a role." };
  return done(teamApi.invite(email, role));
}

export async function revokeAction(id: string) {
  return done(teamApi.revoke(id));
}

export async function changeRoleAction(userId: string, role: string) {
  const r = asRole(role);
  return r ? done(teamApi.changeRole(userId, r)) : { error: "Unknown role." };
}

export async function removeAction(userId: string) {
  return done(teamApi.remove(userId));
}
