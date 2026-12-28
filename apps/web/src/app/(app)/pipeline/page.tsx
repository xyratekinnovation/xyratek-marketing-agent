import Link from "next/link";
import { CountryTag, OfferDot, PageHeader, cx } from "@/components/ui";
import { companyById, deals, inrLakh } from "@/lib/mock-data";
import type { Deal } from "@/lib/types";

const STAGES: Deal["stage"][] = ["Meeting booked", "Discovery done", "Proposal sent", "Negotiation", "Won", "Lost"];

export default function Pipeline() {
  const open = deals.filter((d) => d.stage !== "Won" && d.stage !== "Lost");
  const won = deals.filter((d) => d.stage === "Won");
  return (
    <>
      <PageHeader
        guide="pipeline"
        title="Pipeline"
        description={`${open.length} open opportunities worth ${inrLakh(open.reduce((a, d) => a + d.valueInr, 0))}. ${won.length} won so far, worth ${inrLakh(won.reduce((a, d) => a + d.valueInr, 0))}.`}
      />
      <div className="-mx-1 flex gap-4 overflow-x-auto px-1 pb-3">
        {STAGES.map((s) => {
          const col = deals.filter((d) => d.stage === s);
          return (
            <section key={s} className="w-[236px] shrink-0">
              <header className="mb-2 flex items-baseline justify-between px-1">
                <h2
                  className={cx(
                    "text-[14px] font-semibold",
                    s === "Won" ? "text-good" : s === "Lost" ? "text-faint" : "text-ink",
                  )}
                >
                  {s}
                </h2>
                <span className="tabular text-[12.5px] text-muted">
                  {col.length ? inrLakh(col.reduce((a, d) => a + d.valueInr, 0)) : ""}
                </span>
              </header>
              <ul className="space-y-2.5">
                {col.map((d) => {
                  const c = companyById(d.companyId);
                  return (
                    <li key={d.id}>
                      <Link
                        href={`/leads/${c.id}`}
                        className={cx(
                          "block rounded-[var(--radius-box)] border bg-panel p-3.5 hover:border-teal-500",
                          s === "Lost" ? "border-line opacity-60" : "border-line",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[14px] font-semibold leading-snug">{c.name}</span>
                          <CountryTag country={c.country} />
                        </div>
                        <div className="mt-1.5">
                          <OfferDot offer={d.offer} />
                        </div>
                        <div className="tabular mt-2 text-[16px] font-bold">{inrLakh(d.valueInr)}</div>
                        <div className="mt-1 text-[12.5px] text-muted">
                          {d.nextStep}, by {d.due.slice(5).split("-").reverse().join("/")}
                        </div>
                      </Link>
                    </li>
                  );
                })}
                {col.length === 0 && (
                  <li className="rounded-[var(--radius-box)] border border-dashed border-line-strong px-3 py-6 text-center text-[12.5px] text-faint">
                    Nothing here yet
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
