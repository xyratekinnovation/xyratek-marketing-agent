"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { Logo } from "./ui";

/** Shown to someone signed in with Google who is not (or no longer) a member of any workspace. */
export function NoAccess({ message }: { message: string }) {
  const router = useRouter();
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
      <div className="w-full max-w-sm">
        <Logo className="h-8 w-8" />
        <h1 className="mt-6 text-[22px] font-bold tracking-[-0.01em]">No access yet</h1>
        <p className="mt-2 text-[14.5px] text-muted">{message} Ask an admin to invite you, then sign in again.</p>
        <button
          onClick={async () => {
            await authClient.signOut();
            router.replace("/login");
            router.refresh();
          }}
          className="mt-6 flex h-11 w-full items-center justify-center rounded-lg border border-line-strong text-[14.5px] font-semibold hover:bg-panel"
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
