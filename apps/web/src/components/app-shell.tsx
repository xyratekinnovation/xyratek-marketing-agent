"use client";

import type { ReactNode } from "react";
import { setSendingPaused } from "@/app/actions/compliance";
import { switchWorkspace } from "@/app/actions/workspace";
import type { Account } from "./account";
import { Shell } from "./shell";

/** The shell for signed-in pages, wired to the server action that switches workspace. */
export function AppShell({ children, account, notice }: { children: ReactNode; account?: Account; notice?: string }) {
  return (
    <Shell
      account={account}
      notice={notice}
      onSwitchWorkspace={(id) => void switchWorkspace(id)}
      onSetPaused={setSendingPaused}
    >
      {children}
    </Shell>
  );
}
