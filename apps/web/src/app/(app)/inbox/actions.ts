"use server";

import { revalidatePath } from "next/cache";
import { inboxApi } from "@/lib/api";
import type { ReplySort } from "@/lib/inbox";

// Sorting replies. The API checks the caller's role.

export async function sortReplyAction(id: string, as: ReplySort) {
  const r = await inboxApi.sort(id, as);
  if (!r.error) revalidatePath("/", "layout");
  return r;
}
