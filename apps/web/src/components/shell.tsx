"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  BarChart3,
  BookOpen,
  Bot,
  Boxes,
  CheckCheck,
  CircleHelp,
  Gauge,
  Inbox,
  KanbanSquare,
  Megaphone,
  Menu,
  PenLine,
  Search,
  Settings,
  Upload,
  Users,
  X,
} from "lucide-react";
import { type Account, AccountMenu, AccountProvider, can } from "./account";
import { SampleOnlyProvider } from "./help";
import { cx, Logo } from "./ui";
import { drafts, replies } from "@/lib/mock-data";

const NAV: {
  group: string;
  items: { href: string; label: string; icon: typeof Gauge; count?: number; countTone?: "amber" | "teal" }[];
}[] = [
  {
    group: "Daily work",
    items: [
      { href: "/", label: "Dashboard", icon: Gauge },
      { href: "/review", label: "Review queue", icon: CheckCheck, count: drafts.length, countTone: "amber" },
      { href: "/inbox", label: "Inbox", icon: Inbox, count: replies.filter((r) => !r.read).length, countTone: "teal" },
      { href: "/leads", label: "Leads", icon: Users },
      { href: "/pipeline", label: "Pipeline", icon: KanbanSquare },
    ],
  },
  {
    group: "Campaigns and content",
    items: [
      { href: "/campaigns", label: "Campaigns", icon: Megaphone },
      { href: "/content", label: "Content studio", icon: PenLine },
    ],
  },
  {
    group: "Insight",
    items: [
      { href: "/analytics", label: "Analytics", icon: BarChart3 },
      { href: "/agents", label: "Agent console", icon: Bot },
    ],
  },
  {
    group: "Setup",
    items: [
      { href: "/services", label: "Services and ICPs", icon: Boxes },
      { href: "/import", label: "Import leads", icon: Upload },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
  {
    group: "Help",
    items: [
      { href: "/help", label: "Team handbook", icon: BookOpen },
      { href: "/help/glossary", label: "Glossary", icon: CircleHelp },
    ],
  },
];

function NavList({ onNavigate, account }: { onNavigate?: () => void; account?: Account }) {
  const path = usePathname();
  // Signed in: the real number waiting for review. In the preview: the sample drafts.
  const countFor = (it: { href: string; count?: number }) =>
    !account
      ? it.count
      : it.href === "/review"
        ? (account.reviewWaiting ?? undefined)
        : it.href === "/inbox"
          ? (account.inboxToSort ?? undefined)
          : it.count;
  const isActive = (href: string) =>
    href === "/" || href === "/help" ? path === href : path === href || path.startsWith(href + "/");
  return (
    <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-6">
      {NAV.map((g) => (
        <div key={g.group}>
          <div className="px-3 pb-1.5 text-[12px] font-semibold text-teal-100/60">{g.group}</div>
          <ul className="space-y-0.5">
            {g.items.map((it) => {
              const active = isActive(it.href);
              const Icon = it.icon;
              return (
                <li key={it.href}>
                  <Link
                    href={it.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cx(
                      "flex h-9 items-center gap-3 rounded-lg px-3 text-[14px] font-medium transition-colors",
                      active ? "bg-white/12 text-white" : "text-teal-50/75 hover:bg-white/6 hover:text-white",
                    )}
                  >
                    <Icon size={17} strokeWidth={2} className={active ? "text-white" : "text-teal-100/60"} />
                    <span className="flex-1">{it.label}</span>
                    {countFor(it) ? (
                      <span
                        className={cx(
                          "tabular rounded-md px-1.5 text-[12px] font-bold",
                          it.countTone === "amber" ? "bg-amber-600 text-white" : "bg-teal-500 text-white",
                        )}
                      >
                        {countFor(it)}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-6 pb-6 pt-5">
      <Logo className="h-7 w-7" />
      <div className="leading-tight">
        <div className="text-[15px] font-bold text-white">Xyratek</div>
        <div className="text-[12px] text-teal-100/60">Growth Engine</div>
      </div>
    </div>
  );
}

export function Shell({
  children,
  account,
  notice,
  onSwitchWorkspace,
  onSetPaused,
}: {
  children: ReactNode;
  /** The signed-in person; absent in the static preview. */
  account?: Account;
  /** A banner above every page, e.g. when the API is unreachable. */
  notice?: string;
  onSwitchWorkspace?: (workspaceId: string) => void;
  /** Pulls or releases the kill switch; absent in the preview, where the switch only changes on screen. */
  onSetPaused?: (paused: boolean) => Promise<{ error?: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [localSending, setLocalSending] = useState(true);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string>();
  const live = Boolean(account && onSetPaused);
  const sending = live ? !account!.sendingPaused : localSending;
  const toggleSending = async () => {
    if (!live) return setLocalSending((x) => !x);
    setSwitching(true);
    setSwitchError(undefined);
    const r = await onSetPaused!(sending);
    setSwitching(false);
    if (r.error) setSwitchError(r.error);
  };

  return (
    <div className="min-h-screen lg:pl-[248px]">
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-teal-900 lg:flex">
        <Brand />
        <NavList account={account} />
        <div className="border-t border-white/10 px-6 py-4 text-[12.5px] text-teal-100/60">
          Xyratek Innovation Pvt Ltd, Coimbatore
        </div>
      </aside>

      {/* mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button aria-label="Close menu" className="absolute inset-0 bg-ink/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[264px] flex-col bg-teal-900">
            <div className="flex items-center justify-between pr-3">
              <Brand />
              <button
                aria-label="Close menu"
                onClick={() => setOpen(false)}
                className="rounded-lg p-2 text-white/80 hover:bg-white/10"
              >
                <X size={18} />
              </button>
            </div>
            <NavList account={account} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-canvas/90 px-4 backdrop-blur sm:px-8">
        <button
          aria-label="Open menu"
          onClick={() => setOpen(true)}
          className="rounded-lg p-2 text-ink hover:bg-panel lg:hidden"
        >
          <Menu size={20} />
        </button>
        <div className="relative hidden max-w-md flex-1 sm:block">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input
            aria-label="Search brands, people and campaigns"
            placeholder="Search brands, people and campaigns"
            className="h-10 w-full rounded-lg border border-line bg-panel pl-9 pr-3 text-[14px] placeholder:text-faint focus:border-teal-500 focus:outline-none"
          />
        </div>
        <div className="ml-auto flex items-center gap-3">
          <button
            onClick={() => void toggleSending()}
            disabled={switching || (account ? !can(account.role, "pause_sending") : false)}
            role="switch"
            aria-checked={sending}
            className={cx(
              "flex h-9 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-60",
              sending ? "border-good/30 bg-good-50 text-good" : "border-bad/30 bg-bad-50 text-bad",
            )}
            title={
              account && !can(account.role, "pause_sending")
                ? "Only admins and growth managers can pause sending"
                : (switchError ??
                  (sending ? "Pause all sending in this workspace (the kill switch)" : "Resume sending"))
            }
          >
            <span className={cx("h-2 w-2 rounded-full", sending ? "bg-good" : "bg-bad")} />
            {sending ? "Sending on" : "All sending paused"}
          </button>
          {account ? (
            <AccountMenu account={account} onSwitch={onSwitchWorkspace} />
          ) : (
            <div
              className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-600 text-[13px] font-bold text-white"
              title="Priya S., Growth manager"
            >
              PS
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-4 py-7 sm:px-8">
        {notice && (
          <p
            role="status"
            className="mb-5 rounded-lg border border-amber-100 bg-amber-50 px-4 py-3 text-[13.5px] text-amber-700"
          >
            {notice}
          </p>
        )}
        <AccountProvider value={account ?? null}>
          <SampleOnlyProvider value={!account}>{children}</SampleOnlyProvider>
        </AccountProvider>
      </main>
    </div>
  );
}
