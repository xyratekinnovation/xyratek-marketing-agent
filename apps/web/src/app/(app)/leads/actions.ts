"use server";

import { revalidatePath } from "next/cache";
import { leadsApi } from "@/lib/api";
import type { LeadQuery } from "@/lib/leads";

// Changes from the Leads and Company 360 screens. The API checks the caller's role.

export async function leadAction(leadIds: string[], action: "assign_to_me" | "unassign" | "do_not_contact") {
  const r = await leadsApi.act(leadIds, action);
  if (!r.error) revalidatePath("/leads", "layout");
  return r;
}

export async function exportLeadsAction(query: LeadQuery) {
  return leadsApi.export(query);
}

export async function websiteCheckAction(companyId: string) {
  const r = await leadsApi.requestWebsiteCheck(companyId);
  if (!r.error) revalidatePath(`/leads/${companyId}`);
  return r;
}
