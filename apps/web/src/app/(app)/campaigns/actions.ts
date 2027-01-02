"use server";

import { revalidatePath } from "next/cache";
import { campaignsApi } from "@/lib/api";
import type { AudienceSettings, CampaignStep } from "@/lib/campaigns";

// Changes from the Campaigns screens. The API checks the caller's role and that the campaign is a draft.

export async function previewAudienceAction(settings: AudienceSettings) {
  return campaignsApi.preview(settings);
}

export async function createCampaignAction(
  body: AudienceSettings & { name: string; steps: CampaignStep[]; dailyCap: number },
) {
  const r = await campaignsApi.create(body);
  if (r.id) revalidatePath("/campaigns");
  return r;
}

export async function updateCampaignAction(
  id: string,
  body: { name?: string; steps?: CampaignStep[]; dailyCap?: number },
) {
  const r = await campaignsApi.update(id, body);
  if (!r.error) revalidatePath(`/campaigns/${id}`);
  return r;
}

export async function refreshAudienceAction(id: string) {
  const r = await campaignsApi.refresh(id);
  if (!r.error) revalidatePath(`/campaigns/${id}`);
  return r;
}

export async function requestPlanAction(id: string) {
  const r = await campaignsApi.requestPlan(id);
  if (!r.error) revalidatePath(`/campaigns/${id}`);
  return r;
}

export async function campaignBrandsAction(id: string, companyIds: string[], action: "remove" | "restore") {
  const r = await campaignsApi.brands(id, companyIds, action);
  if (!r.error) revalidatePath(`/campaigns/${id}`);
  return r;
}

export async function deleteCampaignAction(id: string) {
  const r = await campaignsApi.remove(id);
  if (!r.error) revalidatePath("/campaigns");
  return r;
}

export async function requestDraftsAction(id: string) {
  const r = await campaignsApi.requestDrafts(id);
  if (!r.error) revalidatePath(`/campaigns/${id}`);
  return r;
}

export async function startCampaignAction(id: string) {
  const r = await campaignsApi.start(id);
  if (!r.error) revalidatePath(`/campaigns/${id}`);
  return r;
}

export async function pauseCampaignAction(id: string) {
  const r = await campaignsApi.pause(id);
  if (!r.error) revalidatePath(`/campaigns/${id}`);
  return r;
}
