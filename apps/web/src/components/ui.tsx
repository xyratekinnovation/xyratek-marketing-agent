import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { GuideBadges, PageGuide } from "@/components/help";
import type { GuideKey } from "@/lib/guides";
import { COUNTRIES, OFFERS, STATUS_LABEL } from "@/lib/mock-data";
import type { Country, LeadStatus, Offer, Tier } from "@/lib/types";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

/* ---------- layout ---------- */
export function PageHeader({
  title,
  description,
  actions,
  guide,
  sample,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** Shows the page's labels (live or sample, AI used) and its "How this page works" guide. */
  guide?: GuideKey;
  /** This page fell back to sample data, so label it as sample whatever its guide says. */
  sample?: boolean;
}) {
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-[26px] font-bold leading-tight tracking-[-0.02em] text-ink">{title}</h1>
          {description && <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted">{description}</p>}
          {guide && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <GuideBadges guideKey={guide} sample={sample} />
            </div>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {guide && <PageGuide guideKey={guide} />}
    </>
  );
}

/* ---------- panels ---------- */
export function Panel({
  title,
  action,
  children,
  className,
  pad = true,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  pad?: boolean;
}) {
  return (
    <section className={cx("rounded-[var(--radius-box)] border border-line bg-panel", className)}>
      {title && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          {action}
        </header>
      )}
      <div className={pad ? "p-5" : ""}>{children}</div>
    </section>
  );
}

/* ---------- controls ---------- */
type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "review";
const btn: Record<BtnVariant, string> = {
  primary: "bg-teal-600 text-white hover:bg-teal-700 border-transparent",
  secondary: "bg-panel text-ink border-line-strong hover:bg-canvas",
  ghost: "bg-transparent text-muted border-transparent hover:bg-canvas hover:text-ink",
  danger: "bg-panel text-bad border-line-strong hover:bg-bad-50",
  review: "bg-amber-600 text-white hover:bg-amber-700 border-transparent",
};
export function Button({
  variant = "secondary",
  className,
  size = "md",
  ...props
}: ComponentProps<"button"> & { variant?: BtnVariant; size?: "sm" | "md" }) {
  return (
    <button
      {...props}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-3 text-[13px]" : "h-10 px-4 text-[14px]",
        btn[variant],
        className,
      )}
    />
  );
}
export function ButtonLink({
  href,
  variant = "secondary",
  children,
  className,
}: {
  href: string;
  variant?: BtnVariant;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cx(
        "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border px-4 text-[14px] font-semibold transition-colors",
        btn[variant],
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-semibold text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12.5px] text-faint">{hint}</span>}
    </label>
  );
}
export const inputCls =
  "h-10 w-full rounded-lg border border-line-strong bg-panel px-3 text-[14px] text-ink placeholder:text-faint focus:border-teal-500 focus:outline-none";

/* ---------- data atoms ---------- */
export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "teal" | "amber" | "good" | "bad";
  className?: string;
}) {
  const tones = {
    neutral: "bg-canvas text-muted border-line",
    teal: "bg-teal-50 text-teal-700 border-teal-100",
    amber: "bg-amber-50 text-amber-700 border-amber-100",
    good: "bg-good-50 text-good border-transparent",
    bad: "bg-bad-50 text-bad border-transparent",
  };
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[12px] font-semibold",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function TierBadge({ tier }: { tier: Tier }) {
  const t = {
    A: "bg-teal-600 text-white",
    B: "bg-teal-100 text-teal-900",
    C: "bg-canvas text-muted border border-line",
  }[tier];
  return (
    <span
      className={cx("inline-flex h-6 w-6 items-center justify-center rounded-md text-[12px] font-bold", t)}
      title={`Tier ${tier}`}
    >
      {tier}
    </span>
  );
}

export function StatusPill({ status }: { status: LeadStatus }) {
  const tone: Record<LeadStatus, "neutral" | "teal" | "amber" | "good" | "bad"> = {
    discovered: "neutral",
    researched: "neutral",
    qualified: "teal",
    drafted: "amber",
    approved: "teal",
    in_sequence: "teal",
    replied: "good",
    meeting: "good",
    closed: "neutral",
  };
  return <Badge tone={tone[status]}>{STATUS_LABEL[status]}</Badge>;
}

const FLAG: Record<Country, string> = { IN: "IN", AE: "AE", GB: "UK" };
export function CountryTag({ country, withName }: { country: Country; withName?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
      <span className="inline-flex h-5 min-w-7 items-center justify-center rounded bg-canvas px-1 text-[11px] font-bold text-ink ring-1 ring-line">
        {FLAG[country]}
      </span>
      {withName && COUNTRIES[country].name}
    </span>
  );
}

export function OfferDot({ offer, label }: { offer: Offer; label?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-ink">
      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: OFFERS[offer].color }} />
      {label !== false && OFFERS[offer].short}
    </span>
  );
}

/** The signature element: fit for each of the three launch offers, as three short bars. */
export function FitMeter({
  fit,
  recommended,
  size = "sm",
}: {
  /** Null: not scored yet. */
  fit: Record<Offer, number | null>;
  recommended?: Offer | null;
  size?: "sm" | "lg";
}) {
  const order: Offer[] = ["configurator", "site3d", "automation"];
  const show = (o: Offer) => fit[o] ?? "–";
  if (size === "lg") {
    return (
      <div className="space-y-3">
        {order.map((o) => (
          <div key={o}>
            <div className="mb-1 flex items-baseline justify-between text-[13px]">
              <span className={cx("font-semibold", o === recommended ? "text-ink" : "text-muted")}>
                {OFFERS[o].label}
                {o === recommended && <span className="ml-2 font-semibold text-teal-700">Recommended</span>}
              </span>
              <span className="tabular font-bold text-ink">{show(o)}</span>
            </div>
            <div className="h-2 rounded-full bg-canvas">
              <div
                className="h-2 rounded-full"
                style={{ width: `${fit[o] ?? 0}%`, background: OFFERS[o].color, opacity: o === recommended ? 1 : 0.45 }}
              />
            </div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div
      className="flex w-[92px] flex-col gap-[3px]"
      aria-label={order.map((o) => `${OFFERS[o].short} ${show(o)}`).join(", ")}
      title={order.map((o) => `${OFFERS[o].short}: ${show(o)}`).join("\n")}
    >
      {order.map((o) => (
        <div key={o} className="h-[5px] rounded-full bg-canvas">
          <div
            className="h-[5px] rounded-full"
            style={{ width: `${fit[o] ?? 0}%`, background: OFFERS[o].color, opacity: o === recommended ? 1 : 0.4 }}
          />
        </div>
      ))}
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "good" | "bad" | "amber";
}) {
  return (
    <div className="rounded-[var(--radius-box)] border border-line bg-panel px-5 py-4">
      <div className="text-[13px] font-medium text-muted">{label}</div>
      <div className="tabular mt-1 text-[28px] font-bold leading-none tracking-[-0.02em] text-ink">{value}</div>
      {sub && (
        <div
          className={cx(
            "mt-2 text-[12.5px]",
            tone === "good"
              ? "text-good"
              : tone === "bad"
                ? "text-bad"
                : tone === "amber"
                  ? "text-amber-700"
                  : "text-faint",
          )}
        >
          {sub}
        </div>
      )}
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  // Isometric cube: a nod to the 3D work Xyratek sells.
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <path d="M16 3 28 10v12L16 29 4 22V10z" fill="#0e7c7b" />
      <path d="M16 3 28 10 16 17 4 10z" fill="#13918f" />
      <path d="M16 17v12l12-7V10z" fill="#08393a" />
    </svg>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[var(--radius-box)] border border-dashed border-line-strong bg-panel px-6 py-14 text-center">
      <h3 className="text-[16px] font-semibold text-ink">{title}</h3>
      <p className="mt-1 max-w-md text-[14px] text-muted">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
