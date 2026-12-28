"use server";

import { revalidatePath } from "next/cache";
import type { ServiceInput } from "@/components/services-view";
import { type ActionResult, type MatchPreview, servicesApi } from "@/lib/api";
import type { Rules } from "@/lib/services";

// Changes from the Services screen. The API checks the caller's role and every field; these only
// pass the request on and refresh the page.

async function done(result: Promise<ActionResult>) {
  const r = await result;
  if (!r.error) revalidatePath("/services");
  return r;
}

export async function saveServiceAction(id: string | null, input: ServiceInput): Promise<ActionResult> {
  return done(id ? servicesApi.update(id, input) : servicesApi.create(input));
}

export async function saveIcpAction(
  serviceId: string,
  icpId: string | null,
  input: { name: string; rules: Rules; active: boolean },
): Promise<ActionResult> {
  return done(icpId ? servicesApi.updateIcp(icpId, input) : servicesApi.createIcp(serviceId, input));
}

export async function previewIcpAction(rules: Rules): Promise<{ data?: MatchPreview; error?: string }> {
  return servicesApi.preview(rules);
}
