"use server";

import { revalidatePath } from "next/cache";
import { env } from "@/env";
import { mailboxesApi } from "@/lib/api";

/** Where Google sends the admin back after they sign in; must be listed in the Google client's redirect URIs. */
export const mailboxRedirectUri = async () => new URL("/mailboxes/callback", env.NEXT_PUBLIC_APP_URL).toString();

export async function connectMailboxAction() {
  return mailboxesApi.connectUrl(await mailboxRedirectUri());
}

export async function setMailboxLimitAction(id: string, dailyLimit: number) {
  const r = await mailboxesApi.setLimit(id, dailyLimit);
  if (!r.error) revalidatePath("/settings");
  return r;
}

export async function testMailboxAction(id: string) {
  const r = await mailboxesApi.test(id);
  if (!r.error) revalidatePath("/settings");
  return r;
}

export async function removeMailboxAction(id: string) {
  const r = await mailboxesApi.remove(id);
  if (!r.error) revalidatePath("/settings");
  return r;
}
