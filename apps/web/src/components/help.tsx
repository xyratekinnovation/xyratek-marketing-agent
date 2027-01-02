"use client";

import { describeRole } from "@xyratek/ai/catalog";
import { BookOpen, ChevronDown, CircleHelp, Lock, ShieldCheck, Sparkles, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { createContext, type ReactNode, useContext, useId, useState, useSyncExternalStore } from "react";
import { ROLE_LABELS, useAccount } from "@/components/account";
import { GLOSSARY, type GlossaryKey } from "@/lib/glossary";
import { type AiTask, type Guide, GUIDES, type GuideKey } from "@/lib/guides";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const storageKey = (key: GuideKey) => `xyratek:guide-hidden:${key}`;

const HIDDEN_EVENT = "xyratek:guide-hidden";
/** Used when browser storage is blocked, so the panel still folds for this visit. */
const hiddenThisVisit = new Set<GuideKey>();

function readHidden(key: GuideKey) {
  try {
    return localStorage.getItem(storageKey(key)) === "1";
  } catch {
    return hiddenThisVisit.has(key);
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(HIDDEN_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(HIDDEN_EVENT, onChange);
  };
}

/** Remembers, per page and per browser, whether the person folded the guide away. Storage can fail. */
function useGuideOpen(key: GuideKey) {
  const hidden = useSyncExternalStore(
    subscribe,
    () => readHidden(key),
    () => false,
  );
  const toggle = () => {
    if (hidden) hiddenThisVisit.delete(key);
    else hiddenThisVisit.add(key);
    try {
      if (hidden) localStorage.removeItem(storageKey(key));
      else localStorage.setItem(storageKey(key), "1");
    } catch {
      /* storage blocked: remembered for this visit only */
    }
    window.dispatchEvent(new Event(HIDDEN_EVENT));
  };
  return [!hidden, toggle] as const;
}

const DATA_LABEL: Record<Guide["data"], { text: string; tone: string; title: string } | null> = {
  live: { text: "Live data", tone: "border-good/30 bg-good-50 text-good", title: "This page shows our real data." },
  partly: {
    text: "Partly live",
    tone: "border-amber-100 bg-amber-50 text-amber-700",
    title: "Some sections show real data; the rest are fictional samples.",
  },
  sample: {
    text: "Sample data",
    tone: "border-amber-100 bg-amber-50 text-amber-700",
    title: "Fictional brands and people, for learning the screen. Nothing here is real yet.",
  },
  none: null,
};

/** True where every screen shows sample data whatever it would normally show: the static preview, or when the API is down. */
const SampleOnly = createContext(false);
export const SampleOnlyProvider = SampleOnly.Provider;

/** The small labels beside a page title: whether the data is real, and which AI works here. */
export function GuideBadges({ guideKey, sample }: { guideKey: GuideKey; sample?: boolean }) {
  const g = GUIDES[guideKey];
  const forced = useContext(SampleOnly) || sample;
  const data = DATA_LABEL[forced && g.data !== "none" ? "sample" : g.data];
  // Only AI that is built counts: a planned task ("Not built yet") must not make the page claim it uses AI.
  const models = [...new Set(g.ai.filter((t) => !t.plannedIn).map((t) => describeRole(t.role)[0]!.name))];
  const plannedOnly = g.ai.length > 0 && models.length === 0;
  return (
    <>
      {data && (
        <span
          title={forced ? data.title : (g.liveNote ?? data.title)}
          className={cx("rounded-md border px-2 py-1 text-[12px] font-semibold", data.tone)}
        >
          {data.text}
        </span>
      )}
      <a
        href="#ai-on-this-page"
        className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-1 text-[12px] font-semibold text-muted hover:text-ink"
        title="Which AI works on this page, and what it sees"
      >
        <Sparkles size={13} aria-hidden />{" "}
        {models.length ? `AI: ${models.join(", ")}` : plannedOnly ? "No AI yet (planned)" : "No AI on this page"}
      </a>
    </>
  );
}

/** "How this page works": purpose, who, steps, the AI used, and common problems. */
export function PageGuide({ guideKey }: { guideKey: GuideKey }) {
  const g = GUIDES[guideKey];
  const [open, toggle] = useGuideOpen(guideKey);
  const account = useAccount();
  const bodyId = useId();
  const forYou = account && g.who.roles.includes(account.role);

  return (
    <section className="mb-6 rounded-[var(--radius-box)] border border-teal-100 bg-teal-50/40">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left"
      >
        <span className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
          <BookOpen size={16} className="shrink-0 text-teal-700" aria-hidden />
          <span>
            How this page works
            {!open && <span className="hidden font-normal text-muted md:inline">: {g.purpose}</span>}
          </span>
        </span>
        <span className="flex items-center gap-1 text-[13px] font-semibold text-teal-700">
          {open ? "Hide guide" : "Show guide"}
          <ChevronDown size={15} className={cx("transition-transform", open && "rotate-180")} aria-hidden />
        </span>
      </button>

      {open && (
        <div id={bodyId} className="border-t border-teal-100 px-5 pb-5 pt-4">
          <p className="max-w-3xl text-[14.5px]">{g.purpose}</p>
          <p className="mt-1.5 text-[13px] text-muted">
            Who: {g.who.roles.map((r) => ROLE_LABELS[r]).join(", ")}. {g.who.when}.
            {forYou === false && " Your role can look here but not change things."}
          </p>

          <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div>
              <h3 className="text-[13px] font-semibold">Step by step</h3>
              <ol className="mt-2 space-y-2 text-[14px]">
                {g.steps.map((s, i) => (
                  <li key={s} className="flex gap-3">
                    <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-600 text-[11.5px] font-bold text-white">
                      {i + 1}
                    </span>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
              {g.problems && g.problems.length > 0 && (
                <>
                  <h3 className="mt-5 text-[13px] font-semibold">If something looks wrong</h3>
                  <dl className="mt-2 space-y-2 text-[13.5px]">
                    {g.problems.map((p) => (
                      <div key={p.if}>
                        <dt className="font-semibold">{p.if}</dt>
                        <dd className="text-muted">{p.then}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
            </div>
            <AiOnPage guide={g} />
          </div>

          <p className="mt-5 text-[13px] text-muted">
            Full routines for each role are in the{" "}
            <Link href="/help" className="font-semibold text-teal-700 hover:underline">
              Team handbook
            </Link>
            ; unfamiliar words are in the{" "}
            <Link href="/help/glossary" className="font-semibold text-teal-700 hover:underline">
              Glossary
            </Link>
            .
          </p>
        </div>
      )}
    </section>
  );
}

function AiOnPage({ guide: g }: { guide: Guide }) {
  return (
    <div id="ai-on-this-page" className="scroll-mt-24 self-start rounded-lg border border-line bg-panel p-4">
      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold">
        <Sparkles size={14} className="text-teal-700" aria-hidden /> AI on this page
      </h3>
      {g.ai.length === 0 ? (
        <p className="mt-2 text-[13.5px] text-muted">{g.noAi ?? "No AI on this page."}</p>
      ) : (
        <ul className="mt-2 space-y-3">
          {g.ai.map((t) => (
            <AiTaskRow key={t.task} task={t} />
          ))}
        </ul>
      )}
      {g.ai.length > 0 && (
        <p className="mt-3 flex gap-1.5 text-[12.5px] text-amber-700">
          <TriangleAlert size={14} className="mt-px shrink-0" aria-hidden />
          AI can get facts wrong. A person checks everything before it reaches a brand.
        </p>
      )}
    </div>
  );
}

/** One AI job: what it does, the models (first choice, then fallback) and what it may see. */
export function AiTaskRow({ task: t, compact }: { task: AiTask; compact?: boolean }) {
  const models = describeRole(t.role).filter((m) => t.data === "public" || m.personalDataAllowed);
  return (
    <li className="text-[13.5px]">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold">{t.task}</span>
        {t.plannedIn && (
          <span className="rounded bg-canvas px-1.5 py-0.5 text-[11.5px] font-semibold text-muted">
            Not built yet ({t.plannedIn})
          </span>
        )}
      </div>
      {!compact && <p className="mt-0.5 text-muted">{t.detail}</p>}
      <p className="mt-1">
        {models.map((m, i) => (
          <span key={m.model}>
            {i > 0 && <span className="text-muted">, if unavailable </span>}
            <span title={m.note}>{m.name}</span>
          </span>
        ))}
      </p>
      <p className="mt-0.5 flex items-center gap-1 text-[12.5px] text-muted">
        {t.data === "personal" ? (
          <>
            <Lock size={12} aria-hidden /> Sees names and job titles, so only Claude may do this.
          </>
        ) : (
          <>
            <ShieldCheck size={12} aria-hidden /> Sees public information only, never personal details.
          </>
        )}
      </p>
    </li>
  );
}

/** A word with a small "?" that explains it, linking to the Glossary. */
export function Term({ k, children }: { k: GlossaryKey; children?: ReactNode }) {
  const entry = GLOSSARY[k]!;
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="relative inline-flex items-baseline">
      {children ?? entry.term}
      <button
        type="button"
        aria-label={`What does ${entry.term} mean?`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        className="ml-0.5 self-center text-faint hover:text-teal-700"
      >
        <CircleHelp size={13} aria-hidden />
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className="absolute left-0 top-full z-30 mt-1 w-64 rounded-lg border border-line bg-panel p-3 text-left text-[13px] font-normal normal-case leading-snug text-ink shadow-lg"
        >
          <span className="block font-semibold">{entry.term}</span>
          <span className="mt-1 block text-muted">{entry.meaning}</span>
        </span>
      )}
    </span>
  );
}
