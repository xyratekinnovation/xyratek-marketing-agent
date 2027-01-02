"use server";

import { revalidatePath } from "next/cache";
import { complianceApi } from "@/lib/api";
import type { Country } from "@/lib/types";

// The kill switch and country confirmations. The API checks the caller's role.

export async function setSendingPaused(paused: boolean) {
  const r = await (paused ? complianceApi.pause() : complianceApi.resume());
  if (!r.error) revalidatePath("/", "layout");
  return r;
}

export async function confirmCountryAction(country: Country, note: string) {
  const r = await complianceApi.confirm(country, note);
  if (!r.error) revalidatePath("/settings");
  return r;
}

export async function withdrawCountryAction(country: Country) {
  const r = await complianceApi.withdraw(country);
  if (!r.error) revalidatePath("/settings");
  return r;
}
