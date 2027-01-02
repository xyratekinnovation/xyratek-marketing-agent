// Google sends the admin back here after they sign in to connect a mailbox. We hand the code to the API,
// which checks it belongs to this person and stores the mailbox, then go back to Settings > Mailboxes.
import { NextResponse, type NextRequest } from "next/server";
import { mailboxRedirectUri } from "@/app/actions/mailboxes";
import { env } from "@/env";
import { mailboxesApi } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const back = new URL("/settings", env.NEXT_PUBLIC_APP_URL);
  back.searchParams.set("tab", "Mailboxes");
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (req.nextUrl.searchParams.get("error") || !code || !state) {
    back.searchParams.set("mailboxError", "Google sign-in was cancelled, so no mailbox was connected.");
    return NextResponse.redirect(back);
  }
  const r = await mailboxesApi.complete({ code, state, redirectUri: await mailboxRedirectUri() });
  if (r.email) back.searchParams.set("connected", r.email);
  else back.searchParams.set("mailboxError", r.error ?? "Could not connect the mailbox.");
  return NextResponse.redirect(back);
}
