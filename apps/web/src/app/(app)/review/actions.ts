"use server";

import { revalidatePath } from "next/cache";
import { reviewApi } from "@/lib/api";
import type { RejectReason } from "@/lib/review";

// Review decisions. The API checks the role, that the email is still waiting, and the rules on edits.

export async function approveAction(id: string, edits?: { subject?: string; body?: string }) {
  const r = await reviewApi.approve(id, edits ?? {});
  if (!r.error) revalidatePath("/", "layout");
  return r;
}

export async function rejectAction(id: string, reason: RejectReason, note?: string) {
  const r = await reviewApi.reject(id, reason, note);
  if (!r.error) revalidatePath("/", "layout");
  return r;
}

export async function redraftAction(id: string) {
  const r = await reviewApi.redraft(id);
  if (!r.error) revalidatePath("/", "layout");
  return r;
}
