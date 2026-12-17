// Sends anyone without a session cookie to the sign-in page. The cookie is only a hint: every page
// and the API still check the session itself.
import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";
import { env } from "@/env";

export function proxy(request: NextRequest) {
  if (env.AUTH_DEV_BYPASS) return NextResponse.next();
  if (getSessionCookie(request)) return NextResponse.next();
  const login = new URL("/login", request.url);
  if (request.nextUrl.pathname !== "/") login.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except sign-in itself, Next.js internals and static files.
  matcher: ["/((?!login|api/auth|_next/|favicon\\.ico|.*\\.(?:svg|png|jpg|ico|woff2?)$).*)"],
};
