"use server";

import { revalidatePath } from "next/cache";
import { type ImportRequest, importsApi } from "@/lib/api";

// The API checks the caller's role, the file and every row; these only pass the request on.

export async function previewImportAction(body: ImportRequest) {
  return importsApi.preview(body);
}

export async function runImportAction(body: ImportRequest) {
  const r = await importsApi.run(body);
  if (r.data) revalidatePath("/leads");
  return r;
}
