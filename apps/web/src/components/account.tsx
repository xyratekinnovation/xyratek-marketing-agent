"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { cx } from "./ui";

export type Role = "admin" | "growth_manager" | "reviewer" | "viewer";

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  growth_manager: "Growth manager",
  reviewer: "Reviewer",
  viewer: "Viewer",
};

export interface Account {
  name: string;
  email: string;
  role: Role;
  workspace: { id: string; name: string };
  workspaces: { id: string; name: string; role: Role }[];
  /** Emails waiting for review, for the menu badge; null when it could not be counted. */
  reviewWaiting?: number | null;
  /** Replies waiting to be sorted, for the menu badge; null when it could not be counted. */
  inboxToSort?: number | null;
  /** The kill switch: while true, nothing is sent from this workspace. */
  sendingPaused?: boolean;
}

const AccountContext = createContext<Account | null>(null);

export const AccountProvider = AccountContext.Provider;

/** The signed-in person, for showing or hiding actions. The API enforces the same rules regardless. */
export function useAccount() {
  return useContext(AccountContext);
}

/** What a role may do in the dashboard. Mirrors the API's @Roles() checks. */
export function can(
  role: Role | undefined,
  action: "manage_team" | "pause_sending" | "edit_targeting" | "edit" | "review",
) {
  if (!role) return false;
  if (action === "manage_team") return role === "admin";
  if (action === "pause_sending" || action === "edit_targeting") return role === "admin" || role === "growth_manager";
  // "edit" and "review" (approve or reject emails): everyone but viewers.
  return role !== "viewer";
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

/** Avatar button with the person's name, role, workspace switcher and sign-out. */
export function AccountMenu({ account, onSwitch }: { account: Account; onSwitch?: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  async function signOut() {
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account: ${account.name}, ${ROLE_LABELS[account.role]}`}
        className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-600 text-[13px] font-bold text-white"
      >
        {initials(account.name)}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-11 z-30 w-72 rounded-xl border border-line bg-panel p-2 shadow-lg"
        >
          <div className="px-3 py-2">
            <div className="text-[14px] font-semibold">{account.name}</div>
            <div className="truncate text-[13px] text-muted">{account.email}</div>
            <div className="mt-1 text-[12.5px] text-muted">
              {ROLE_LABELS[account.role]} in {account.workspace.name}
            </div>
          </div>
          {account.workspaces.length > 1 && onSwitch && (
            <div className="border-t border-line py-1">
              <div className="px-3 pb-1 pt-2 text-[12px] font-semibold text-muted">Switch workspace</div>
              {account.workspaces.map((w) => (
                <button
                  key={w.id}
                  role="menuitemradio"
                  aria-checked={w.id === account.workspace.id}
                  onClick={() => onSwitch(w.id)}
                  className={cx(
                    "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13.5px] hover:bg-canvas",
                    w.id === account.workspace.id && "font-semibold",
                  )}
                >
                  {w.name}
                  <span className="text-[12px] text-muted">{ROLE_LABELS[w.role]}</span>
                </button>
              ))}
            </div>
          )}
          <div className="border-t border-line pt-1">
            <button
              role="menuitem"
              onClick={signOut}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13.5px] hover:bg-canvas"
            >
              <LogOut size={15} /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
