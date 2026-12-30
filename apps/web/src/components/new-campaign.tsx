"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { can, useAccount } from "@/components/account";
import { StepsEditor } from "@/components/steps-editor";
import { Button, cx, Field, inputCls, OfferDot, PageHeader, Panel, TierBadge } from "@/components/ui";
import {
  type AudiencePreview,
  type AudienceSettings,
  type CampaignOptions,
  type CampaignStep,
  sendingDays,
  SKIP_WORDS,
  stepProblems,
} from "@/lib/campaigns";
import { COUNTRIES } from "@/lib/mock-data";
import type { Country, Offer, Tier } from "@/lib/types";

const STEPS = ["Offer", "Who to reach", "Sequence", "Name and limit"] as const;

/** The server actions behind the wizard. Left out in the static preview, where nothing is saved. */
export interface NewCampaignEditor {
  preview: (s: AudienceSettings) => Promise<{ data?: AudiencePreview; error?: string }>;
  create: (
    b: AudienceSettings & { name: string; steps: CampaignStep[]; dailyCap: number },
  ) => Promise<{ id?: string; error?: string }>;
}

/** A labelled group of toggle buttons. A fieldset, not a label, so each button keeps its own name. */
function Group({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-1.5 block text-[13px] font-semibold text-ink">{label}</legend>
      {children}
      {hint && <span className="mt-1 block text-[12.5px] text-faint">{hint}</span>}
    </fieldset>
  );
}

export function NewCampaign({
  options,
  notice,
  editor,
}: {
  options: CampaignOptions;
  notice?: string;
  editor?: NewCampaignEditor;
}) {
  const router = useRouter();
  const account = useAccount();
  const live = Boolean(editor);
  const canEdit = live && can(account?.role, "edit_targeting");
  const first = options.offers[0];
  const [step, setStep] = useState(0);
  const [offer, setOffer] = useState<Offer | undefined>(first?.offer);
  const [countries, setCountries] = useState<Country[]>(["IN"]);
  const [tiers, setTiers] = useState<Tier[]>(["A", "B"]);
  const [categories, setCategories] = useState<string[]>([]);
  const [icpId, setIcpId] = useState<string>("");
  const [steps, setSteps] = useState<CampaignStep[]>(first?.defaultSteps ?? []);
  const [stepsEdited, setStepsEdited] = useState(false);
  const [name, setName] = useState("");
  const [cap, setCap] = useState(15);
  const [preview, setPreview] = useState<AudiencePreview>();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  const offerInfo = options.offers.find((o) => o.offer === offer);
  const icps = options.icps.filter((i) => i.offer === offer);
  const settings: AudienceSettings | null = offer
    ? { offer, countries, tiers, categories, icpId: icpId || null }
    : null;
  const key = JSON.stringify(settings);
  const canCount = countries.length > 0 && tiers.length > 0;

  // Count the audience whenever the settings change (live only; it saves nothing).
  useEffect(() => {
    if (!editor || !settings || !canCount) return;
    let stale = false;
    const t = setTimeout(async () => {
      const r = await editor.preview(settings);
      if (stale) return;
      setPreview(r.data);
      setError(r.error);
    }, 350);
    return () => {
      stale = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const pickOffer = (o: Offer) => {
    setOffer(o);
    setIcpId("");
    if (!stepsEdited) setSteps(options.offers.find((x) => x.offer === o)?.defaultSteps ?? []);
  };
  const toggle = <T,>(arr: T[], v: T, set: (x: T[]) => void) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const chip = (on: boolean) =>
    cx(
      "h-9 rounded-lg border px-3 text-[13.5px] font-semibold",
      on ? "border-teal-600 bg-teal-50 text-teal-700" : "border-line-strong bg-panel text-muted hover:text-ink",
    );

  const blockers = [
    !offer && "Pick an offer.",
    !countries.length && "Pick at least one country.",
    !tiers.length && "Pick at least one tier.",
    ...stepProblems(steps),
    name.trim().length < 3 && "Give the campaign a name (3 characters or more).",
    (cap < 1 || cap > options.maxDailyCap) && `The daily limit is 1 to ${options.maxDailyCap}.`,
    live && canCount && preview?.count === 0 && "No brands would be planned. Widen who to reach.",
  ].filter(Boolean) as string[];

  const create = () =>
    start(async () => {
      if (!editor || !settings) return;
      setError(undefined);
      const r = await editor.create({ ...settings, name: name.trim(), steps, dailyCap: cap });
      if (r.error) setError(r.error);
      else router.push(`/campaigns/${r.id}`);
    });

  if (!options.offers.length) {
    return (
      <>
        <PageHeader guide="newCampaign" title="New campaign" />
        <Panel>
          <p className="text-[14.5px]">
            There are no active lead offers yet. Switch one on in Services and ICPs first; campaigns are built around
            them.
          </p>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader
        guide="newCampaign"
        sample={!live}
        title="New campaign"
        description="Pick the offer and who to reach, set the sequence. The campaign starts as a draft and the strategist suggests a plan; nothing is sent."
      />
      {notice && (
        <p role="status" className="mb-5 rounded-lg border border-line bg-canvas px-4 py-3 text-[13.5px] text-muted">
          {notice}
        </p>
      )}
      {live && !canEdit && (
        <p role="status" className="mb-5 rounded-lg border border-line bg-canvas px-4 py-3 text-[13.5px] text-muted">
          Only admins and growth managers can create campaigns. You can look around; nothing will be saved.
        </p>
      )}

      <ol className="mb-6 flex flex-wrap gap-2">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              type="button"
              onClick={() => setStep(i)}
              aria-current={i === step ? "step" : undefined}
              className={cx(
                "flex h-9 items-center gap-2 rounded-lg px-3 text-[13.5px] font-semibold",
                i === step
                  ? "bg-teal-900 text-white"
                  : i < step
                    ? "bg-teal-50 text-teal-700"
                    : "bg-panel text-muted ring-1 ring-line",
              )}
            >
              {i < step ? <Check size={14} aria-hidden /> : <span className="tabular">{i + 1}</span>} {s}
            </button>
          </li>
        ))}
      </ol>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Panel>
          {step === 0 && (
            <div className="grid gap-3 md:grid-cols-3">
              {options.offers.map((o) => (
                <button
                  type="button"
                  key={o.offer}
                  onClick={() => pickOffer(o.offer)}
                  aria-pressed={offer === o.offer}
                  className={cx(
                    "rounded-[var(--radius-box)] border p-4 text-left",
                    offer === o.offer ? "border-teal-600 ring-2 ring-teal-100" : "border-line hover:border-line-strong",
                  )}
                >
                  <OfferDot offer={o.offer} label={false} />
                  <div className="mt-2 text-[15px] font-semibold">{o.name}</div>
                  <div className="mt-1 text-[13px] text-muted">{o.pitch}</div>
                </button>
              ))}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <Group label="Countries">
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(COUNTRIES) as Country[]).map((c) => (
                    <button
                      type="button"
                      key={c}
                      aria-pressed={countries.includes(c)}
                      className={chip(countries.includes(c))}
                      onClick={() => toggle(countries, c, setCountries)}
                    >
                      {COUNTRIES[c].name}
                    </button>
                  ))}
                </div>
              </Group>
              <Group label="Lead tiers" hint="Tier A fits best. Tier C stays in Leads but is not worth contacting yet.">
                <div className="flex gap-2">
                  {(["A", "B", "C"] as Tier[]).map((t) => (
                    <button
                      type="button"
                      key={t}
                      aria-pressed={tiers.includes(t)}
                      className={chip(tiers.includes(t))}
                      onClick={() => toggle(tiers, t, setTiers)}
                    >
                      Tier {t}
                    </button>
                  ))}
                </div>
              </Group>
              {icps.length > 0 && (
                <Field
                  label="Ideal customer profile (optional)"
                  hint="Only brands that fit this profile's rules. Leave as Any to use every scored brand."
                >
                  <select value={icpId} onChange={(e) => setIcpId(e.target.value)} className={cx(inputCls, "max-w-sm")}>
                    <option value="">Any</option>
                    {icps.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Group label="Categories" hint="None picked means every category.">
                <div className="flex flex-wrap gap-2">
                  {options.categories.map((c) => (
                    <button
                      type="button"
                      key={c}
                      aria-pressed={categories.includes(c)}
                      className={chip(categories.includes(c))}
                      onClick={() => toggle(categories, c, setCategories)}
                    >
                      {c}
                    </button>
                  ))}
                  {!options.categories.length && (
                    <span className="text-[13px] text-muted">No categories known yet: import brands first.</span>
                  )}
                </div>
              </Group>
            </div>
          )}

          {step === 2 && (
            <StepsEditor
              steps={steps}
              onChange={(s) => {
                setSteps(s);
                setStepsEdited(true);
              }}
            />
          )}

          {step === 3 && (
            <div className="space-y-5">
              <Field label="Campaign name" hint="For your team, for example “Configurator, furniture, India”.">
                <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={inputCls} />
              </Field>
              <Field
                label="First emails a day for this campaign"
                hint="Start at 15 or less while sending from xyratek.in. Each mailbox also has its own limit."
              >
                <input
                  type="number"
                  min={1}
                  max={options.maxDailyCap}
                  value={cap}
                  onChange={(e) => setCap(Number(e.target.value))}
                  className={cx(inputCls, "w-40")}
                />
              </Field>
              {blockers.length > 0 && (
                <ul className="space-y-1 text-[13.5px] text-bad">
                  {blockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              )}
              {error && (
                <p role="alert" className="text-[13.5px] text-bad">
                  {error}
                </p>
              )}
              <Button variant="primary" disabled={!canEdit || pending || blockers.length > 0} onClick={create}>
                {pending ? "Creating…" : "Create draft campaign"}
              </Button>
              <p className="text-[12.5px] text-faint">
                Creating plans the brands and asks the strategist for a plan. Nothing is written or sent yet.
              </p>
            </div>
          )}

          {step < 3 && (
            <div className="mt-6 flex justify-between border-t border-line pt-4">
              <Button variant="ghost" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0}>
                Back
              </Button>
              <Button variant="primary" onClick={() => setStep(step + 1)}>
                Continue
              </Button>
            </div>
          )}
        </Panel>

        <Panel title="Who this reaches">
          {!live ? (
            <p className="text-[13.5px] text-muted">
              The count of brands shows here once the app is connected to the API.
            </p>
          ) : !canCount ? (
            <p className="text-[13.5px] text-muted">Pick at least one country and one tier.</p>
          ) : !preview ? (
            <p className="text-[13.5px] text-muted">{error ?? "Counting…"}</p>
          ) : (
            <div className="space-y-4 text-[14px]">
              <div>
                <span className="tabular text-[26px] font-bold">{preview.count}</span>{" "}
                <span className="text-muted">brands would be planned</span>
                {preview.overLimit > 0 && (
                  <div className="text-[12.5px] text-muted">
                    {preview.overLimit} more fit; one campaign plans up to 500.
                  </div>
                )}
                {preview.count > 0 && (
                  <div className="text-[12.5px] text-muted">
                    About {sendingDays(preview.count, cap)} sending days at {cap} a day.
                    {offerInfo ? ` Offer: ${offerInfo.name}.` : ""}
                  </div>
                )}
              </div>
              {Object.values(preview.skipped).some((n) => n > 0) && (
                <div>
                  <div className="mb-1 text-[12.5px] font-semibold text-muted">Left out</div>
                  <ul className="space-y-0.5 text-[13px]">
                    {(Object.keys(SKIP_WORDS) as (keyof typeof SKIP_WORDS)[])
                      .filter((k) => preview.skipped[k] > 0)
                      .map((k) => (
                        <li key={k}>
                          <span className="tabular font-semibold">{preview.skipped[k]}</span> {SKIP_WORDS[k]}
                        </li>
                      ))}
                  </ul>
                </div>
              )}
              {preview.top.length > 0 && (
                <div>
                  <div className="mb-1 text-[12.5px] font-semibold text-muted">Best fits</div>
                  <ul className="divide-y divide-line">
                    {preview.top.map((b) => (
                      <li key={b.name} className="flex items-center justify-between gap-2 py-1.5 text-[13.5px]">
                        <span className="min-w-0 truncate">
                          {b.name} <span className="text-muted">· {b.category ?? "–"}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="tabular text-muted">{b.score}</span>
                          <TierBadge tier={b.tier} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
