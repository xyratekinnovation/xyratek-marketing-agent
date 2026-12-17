"use client";

import { useState } from "react";
import { Logo } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

const ERRORS: Record<string, string> = {
  not_invited: "This Google account has not been invited. Ask an admin to invite the email you signed in with.",
  unable_to_create_user:
    "This Google account has not been invited. Ask an admin to invite the email you signed in with.",
  access_denied: "Google sign-in was cancelled.",
};

/** The sign-in screen. Rendered by app/login/page.tsx, and by the static preview with no props. */
export function LoginView({
  error,
  googleConfigured = true,
  next,
}: {
  error?: string;
  googleConfigured?: boolean;
  next?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const message =
    failed ??
    (error
      ? (ERRORS[error] ?? (error.includes("invited") ? ERRORS.not_invited : `Sign-in failed (${error}). Try again.`))
      : undefined);

  async function signIn() {
    setBusy(true);
    setFailed(undefined);
    const callbackURL = next?.startsWith("/") && !next.startsWith("//") ? next : "/";
    const { error: err } = await authClient.signIn.social({
      provider: "google",
      callbackURL,
      errorCallbackURL: "/login",
    });
    if (err) {
      setFailed(err.message ?? "Could not start Google sign-in.");
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_520px]">
      <div className="relative hidden overflow-hidden bg-teal-900 p-12 text-white lg:flex lg:flex-col">
        <div className="flex items-center gap-2.5">
          <Logo className="h-8 w-8" />
          <span className="text-[17px] font-bold">Xyratek Growth Engine</span>
        </div>
        {/* isometric grid: the 3D viewport Xyratek sells into */}
        <svg
          className="absolute inset-0 h-full w-full opacity-[0.16] [mask-image:linear-gradient(to_left,black,transparent_85%)]"
          aria-hidden
        >
          <defs>
            <pattern id="iso" width="48" height="83.14" patternUnits="userSpaceOnUse">
              <path d="M0 0L48 83.14M48 0L0 83.14M0 41.57H48" stroke="#cfe8e6" strokeWidth="0.8" fill="none" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#iso)" />
        </svg>
        <div className="relative mt-auto max-w-md">
          <p className="text-[30px] font-bold leading-tight tracking-[-0.02em]">
            Find the D2C brands that need 3D and automation, and reach them well.
          </p>
          <p className="mt-4 text-[15px] text-teal-100/75">
            India, UAE and the United Kingdom. Every message reviewed by a person.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-center bg-panel px-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <Logo className="h-8 w-8" />
            <span className="text-[17px] font-bold">Xyratek Growth Engine</span>
          </div>
          <h1 className="text-[24px] font-bold tracking-[-0.01em]">Sign in</h1>
          <p className="mt-1 text-[14px] text-muted">Use the Google account your invitation was sent to.</p>
          {message && (
            <p
              role="alert"
              className="mt-5 rounded-lg border border-bad/30 bg-bad-50 px-3 py-2.5 text-[13.5px] text-bad"
            >
              {message}
            </p>
          )}
          <button
            onClick={signIn}
            disabled={busy || !googleConfigured}
            className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-line-strong text-[14.5px] font-semibold hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? "Opening Google…" : "Continue with Google"}
          </button>
          {!googleConfigured && (
            <p className="mt-3 text-[13px] text-bad">
              Google sign-in is not set up on this server yet (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).
            </p>
          )}
          <p className="mt-4 text-[13px] text-faint">
            Only people invited by an admin can sign in. Turn on 2-Step Verification for your Google account.
          </p>
        </div>
      </div>
    </div>
  );
}
