"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { env } from "@/env";
import { WORKSPACE_COOKIE } from "@/lib/api";

/** Remembers the chosen workspace. The API still checks the person belongs to it on every request. */
export async function switchWorkspace(workspaceId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId)) return;
  (await cookies()).set(WORKSPACE_COOKIE, workspaceId, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/", "layout");
}
