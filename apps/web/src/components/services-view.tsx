"use client";

import { Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { can, useAccount } from "@/components/account";
import { Badge, Button, cx, Field, inputCls, OfferDot, PageHeader, Panel } from "@/components/ui";
import { inrLakh } from "@/lib/mock-data";
import {
  type Country,
  COUNTRY_NAMES,
  describeRules,
  type Icp,
  type Platform,
  PLATFORM_NAMES,
  type Rules,
  type ServiceCard,
  type ServicesData,
} from "@/lib/services";
import { Term } from "@/components/help";

type Result = { error?: string };

export interface MatchPreview {
  total: number;
  matching: number;
  matchingWithUnknowns: number;
  examples: { companyId: string; name: string; unknown: string[] }[];
  nearMisses: { companyId: string; name: string; failed: string[] }[];
}

export interface ServiceInput {
  name: string;
  pitch: string;
  proofPoints: string[];
  startingPriceInr: number | null;
  isLeadOffer: boolean;
  active: boolean;
}

/** The server actions that save changes. Left out in the static preview, where nothing can be saved. */
export interface ServicesEditor {
  saveService: (id: string | null, input: ServiceInput) => Promise<Result>;
  saveIcp: (
    serviceId: string,
    icpId: string | null,
    input: { name: string; rules: Rules; active: boolean },
  ) => Promise<Result>;
  preview: (rules: Rules) => Promise<{ data?: MatchPreview; error?: string }>;
}

/**
 * The Services and ICPs screen. Everyone can read it; admins and growth managers can change it.
 * The agents read the active lead offers and their active ICPs from here.
 */
export function ServicesView({
  leadServices,
  otherServices,
  notice,
  sample,
  editor,
}: ServicesData & { editor?: ServicesEditor }) {
  const account = useAccount();
  const edit = !sample && editor && can(account?.role, "edit_targeting") ? editor : undefined;
  const [adding, setAdding] = useState(false);

  return (
    <>
      <PageHeader
        guide="services"
        sample={sample}
        title="Services and ICPs"
        description="What we sell and who we sell it to. The agents read this page: change it here and the next run looks for different brands and cites different proof."
        actions={
          edit &&
          !adding && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus size={16} /> Add service
            </Button>
          )
        }
      />
      {notice && (
        <p role="status" className="mb-5 rounded-lg border border-line bg-canvas px-4 py-3 text-[13.5px] text-muted">
          {notice}
        </p>
      )}
      {!edit && !sample && account && (
        <p className="mb-5 text-[13.5px] text-muted">Only admins and growth managers can change services and ICPs.</p>
      )}

      {adding && edit && (
        <Panel title="New service" className="mb-6">
          <ServiceForm editor={edit} onDone={() => setAdding(false)} />
        </Panel>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        {leadServices.map((s) => (
          <LeadServiceCard key={s.id} service={s} editor={edit} />
        ))}
      </div>

      <Panel title="Other services" className="mt-6">
        <p className="-mt-1 mb-3 text-[13.5px] text-muted">
          Agents do not look for buyers of these. Make one a lead offer when you are ready to prospect for it.
        </p>
        <ul className="divide-y divide-line">
          {otherServices.map((s) => (
            <OtherServiceRow key={s.id} service={s} editor={edit} />
          ))}
        </ul>
      </Panel>
    </>
  );
}

function LeadServiceCard({ service: s, editor }: { service: ServiceCard; editor?: ServicesEditor }) {
  const [mode, setMode] = useState<"view" | "service" | { icp: Icp | null }>("view");
  const activeIcps = s.icps.filter((i) => i.active);
  const offIcps = s.icps.filter((i) => !i.active);

  return (
    <Panel
      title={s.offer ? <OfferDot offer={s.offer} label={false} /> : s.name}
      action={
        <Badge tone="teal">
          <Term k="leadOffer">Lead offer</Term>
        </Badge>
      }
    >
      {mode === "service" && editor ? (
        <ServiceForm service={s} editor={editor} onDone={() => setMode("view")} />
      ) : typeof mode === "object" && editor ? (
        <IcpForm serviceId={s.id} icp={mode.icp} editor={editor} onDone={() => setMode("view")} />
      ) : (
        <>
          <h2 className="-mt-2 text-[18px] font-bold">{s.name}</h2>
          <div className="mt-1 text-[13px] text-muted">
            {s.startingAtInr ? `Projects from ${inrLakh(s.startingAtInr)}` : "Price on request"}
          </div>
          {s.pitch && <p className="mt-3 text-[13.5px]">{s.pitch}</p>}

          {activeIcps.length === 0 && (
            <p className="mt-5 rounded-lg border border-dashed border-line-strong px-3 py-2.5 text-[13.5px] text-muted">
              No active ideal customer profile, so the agents will not look for buyers of this service.
            </p>
          )}
          {activeIcps.map((icp) => (
            <div key={icp.id} className="mt-5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-[13px] font-semibold">
                  {activeIcps.length > 1 ? icp.name : <Term k="icp">Ideal customer</Term>}
                </h3>
                {editor && (
                  <button
                    type="button"
                    className="text-[13px] font-semibold text-teal-700 hover:underline"
                    onClick={() => setMode({ icp })}
                  >
                    Edit ICP
                  </button>
                )}
              </div>
              <RulesList rules={icp.rules} />
            </div>
          ))}

          <h3 className="mt-5 text-[13px] font-semibold">Proof the agents may cite</h3>
          {s.proof.length ? (
            <ul className="mt-2 space-y-1.5 text-[13.5px]">
              {s.proof.map((p) => (
                <li key={p} className="flex gap-2">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />
                  {p}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[13.5px] text-muted">
              None yet. Drafts for this service will have nothing to cite.
            </p>
          )}

          {offIcps.length > 0 && (
            <p className="mt-4 text-[13px] text-faint">
              Switched off:{" "}
              {offIcps.map((icp, n) => (
                <span key={icp.id}>
                  {n > 0 && ", "}
                  {editor ? (
                    <button type="button" className="underline" onClick={() => setMode({ icp })}>
                      {icp.name}
                    </button>
                  ) : (
                    icp.name
                  )}
                </span>
              ))}
            </p>
          )}

          {editor && (
            <div className="mt-5 flex gap-2">
              <Button size="sm" onClick={() => setMode("service")}>
                Edit service
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setMode({ icp: null })}>
                <Plus size={14} /> Add ICP
              </Button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

function RulesList({ rules }: { rules: Rules }) {
  const rows = describeRules(rules);
  if (!rows.length) return <p className="mt-2 text-[13.5px] text-muted">No rules: every brand fits.</p>;
  return (
    <dl className="mt-2 space-y-2">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[96px_1fr] gap-2 text-[13.5px]">
          <dt className="text-muted">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function OtherServiceRow({ service: s, editor }: { service: ServiceCard; editor?: ServicesEditor }) {
  const [editing, setEditing] = useState(false);
  if (editing && editor) {
    return (
      <li className="py-4">
        <ServiceForm service={s} editor={editor} onDone={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className="flex items-center justify-between gap-3 py-2.5 text-[14px]">
      <span className={cx(!s.active && "text-faint line-through")}>{s.name}</span>
      <span className="flex items-center gap-3">
        {!s.active && <Badge>Switched off</Badge>}
        {s.isLeadOffer && !s.offer && <Badge tone="amber">Lead offer, no offer type</Badge>}
        {editor && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            Edit
          </Button>
        )}
      </span>
    </li>
  );
}

/* ---------- forms ---------- */

const lines = (v: string) =>
  v
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
const commaList = (v: string) =>
  v
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const numberOrNull = (v: string) => (v.trim() === "" ? null : Number(v.replace(/[,\s]/g, "")));

const textareaCls = cx(inputCls, "h-auto min-h-[88px] py-2 leading-relaxed");

function useSave(onDone: () => void) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const save = (run: () => Promise<Result>) =>
    start(async () => {
      const r = await run();
      setError(r.error);
      if (!r.error) onDone();
    });
  return { error, pending, save, setError };
}

function FormButtons({ pending, onCancel, label }: { pending: boolean; onCancel: () => void; label: string }) {
  return (
    <div className="flex gap-2">
      <Button variant="primary" type="submit" disabled={pending}>
        {pending ? "Saving…" : label}
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
        Cancel
      </Button>
    </div>
  );
}

function ErrorLine({ error }: { error?: string }) {
  return error ? (
    <p role="alert" className="text-[13.5px] text-bad">
      {error}
    </p>
  ) : null;
}

function ServiceForm({
  service,
  editor,
  onDone,
}: {
  service?: ServiceCard;
  editor: ServicesEditor;
  onDone: () => void;
}) {
  const { error, pending, save, setError } = useSave(onDone);

  function submit(form: FormData) {
    const price = numberOrNull(String(form.get("price") ?? ""));
    if (price != null && (!Number.isInteger(price) || price < 0)) {
      setError("Enter the starting price as a whole number of rupees, or leave it empty.");
      return;
    }
    const input: ServiceInput = {
      name: String(form.get("name") ?? "").trim(),
      pitch: String(form.get("pitch") ?? "").trim(),
      proofPoints: lines(String(form.get("proof") ?? "")),
      startingPriceInr: price,
      isLeadOffer: form.get("lead") === "on",
      active: form.get("active") === "on",
    };
    save(() => editor.saveService(service?.id ?? null, input));
  }

  return (
    <form action={submit} className="space-y-4">
      <Field label="Name">
        <input name="name" required maxLength={120} defaultValue={service?.name} className={inputCls} />
      </Field>
      <Field label="Pitch" hint="One or two sentences the agents build drafts from.">
        <textarea name="pitch" maxLength={2000} defaultValue={service?.pitch} className={textareaCls} />
      </Field>
      <Field label="Proof the agents may cite" hint="One per line. Only real work: drafts quote these as facts.">
        <textarea name="proof" defaultValue={service?.proof.join("\n")} className={textareaCls} />
      </Field>
      <Field label="Projects from (₹)" hint="Leave empty for price on request.">
        <input
          name="price"
          inputMode="numeric"
          defaultValue={service?.startingAtInr ?? ""}
          className={cx(inputCls, "max-w-[200px]")}
        />
      </Field>
      <div className="flex flex-wrap gap-5 text-[13.5px]">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="lead" defaultChecked={service?.isLeadOffer ?? false} /> Lead offer (agents
          prospect for it)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="active" defaultChecked={service?.active ?? true} /> Active
        </label>
      </div>
      {!service?.offer && (
        <p className="text-[13px] text-faint">
          For now the agents prospect only for the three launch offers. Other services can be marked as lead offers but
          are not prospected yet.
        </p>
      )}
      <ErrorLine error={error} />
      <FormButtons pending={pending} onCancel={onDone} label={service ? "Save service" : "Add service"} />
    </form>
  );
}

const COUNTRIES = Object.keys(COUNTRY_NAMES) as Country[];
const PLATFORMS = (Object.keys(PLATFORM_NAMES) as Platform[]).filter((p) => p !== "unknown");

/** Reads the ICP form into rules. Empty fields are left out, so they do not filter. */
function rulesFrom(form: FormData): Rules | string {
  const n = (key: string) => numberOrNull(String(form.get(key) ?? ""));
  const nums = { variants: n("variants"), ordersMin: n("ordersMin"), ordersMax: n("ordersMax") };
  const minOrderValue: Rules["minOrderValue"] = {};
  for (const c of COUNTRIES) {
    const v = n(`aov_${c}`);
    if (v != null) minOrderValue[c] = v;
    if (v != null && (!Number.isInteger(v) || v < 0))
      return `Enter the ${COUNTRY_NAMES[c]} order value as a whole number.`;
  }
  for (const [k, v] of Object.entries(nums)) {
    if (v != null && (!Number.isInteger(v) || v < 0)) {
      return k === "variants" ? "Enter variants as a whole number." : "Enter monthly orders as whole numbers.";
    }
  }
  if (nums.ordersMin != null && nums.ordersMax != null && nums.ordersMin > nums.ordersMax) {
    return "The lowest monthly orders must not be more than the highest.";
  }
  const rules: Rules = {
    countries: COUNTRIES.filter((c) => form.get(`country_${c}`) === "on"),
    categories: commaList(String(form.get("categories") ?? "")),
    platforms: PLATFORMS.filter((p) => form.get(`platform_${p}`) === "on"),
    ...(nums.variants != null ? { minVariantsPerProduct: nums.variants } : {}),
    ...(Object.keys(minOrderValue).length ? { minOrderValue } : {}),
    ...(nums.ordersMin != null || nums.ordersMax != null
      ? {
          monthlyOrders: {
            ...(nums.ordersMin != null ? { min: nums.ordersMin } : {}),
            ...(nums.ordersMax != null ? { max: nums.ordersMax } : {}),
          },
        }
      : {}),
    ...(form.get("marketplace") === "on" ? { needsMarketplace: true } : {}),
    requiredSignals: lines(String(form.get("signals") ?? "")),
    exclude: lines(String(form.get("exclude") ?? "")),
    excludeDomains: lines(String(form.get("excludeDomains") ?? "")),
    targetRoles: commaList(String(form.get("roles") ?? "")),
    notes: String(form.get("notes") ?? "").trim(),
  };
  return rules;
}

function IcpForm({
  serviceId,
  icp,
  editor,
  onDone,
}: {
  serviceId: string;
  icp: Icp | null;
  editor: ServicesEditor;
  onDone: () => void;
}) {
  const { error, pending, save, setError } = useSave(onDone);
  const [preview, setPreview] = useState<MatchPreview>();
  const [checking, startCheck] = useTransition();
  const r = icp?.rules ?? {};

  function submit(form: FormData) {
    const rules = rulesFrom(form);
    if (typeof rules === "string") return setError(rules);
    const name = String(form.get("name") ?? "").trim();
    save(() => editor.saveIcp(serviceId, icp?.id ?? null, { name, rules, active: form.get("active") === "on" }));
  }

  function check(e: React.MouseEvent<HTMLButtonElement>) {
    const rules = rulesFrom(new FormData(e.currentTarget.form!));
    if (typeof rules === "string") return setError(rules);
    startCheck(async () => {
      const res = await editor.preview(rules);
      setError(res.error);
      setPreview(res.data);
    });
  }

  return (
    <form action={submit} className="space-y-4" onChange={() => setPreview(undefined)}>
      <h2 className="-mt-2 text-[16px] font-bold">{icp ? "Edit ideal customer" : "New ideal customer"}</h2>
      <Field label="Name">
        <input
          name="name"
          required
          maxLength={120}
          defaultValue={icp?.name}
          placeholder="Furniture brands, India"
          className={inputCls}
        />
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold">Countries</legend>
        <div className="flex flex-wrap gap-4 text-[13.5px]">
          {COUNTRIES.map((c) => (
            <label key={c} className="flex items-center gap-2">
              <input type="checkbox" name={`country_${c}`} defaultChecked={r.countries?.includes(c)} />{" "}
              {COUNTRY_NAMES[c]}
            </label>
          ))}
        </div>
      </fieldset>

      <Field label="Categories" hint="Separated by commas. A brand's category only has to contain one of these.">
        <input name="categories" defaultValue={r.categories?.join(", ")} className={inputCls} />
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold">Store platform</legend>
        <div className="flex flex-wrap gap-4 text-[13.5px]">
          {PLATFORMS.map((p) => (
            <label key={p} className="flex items-center gap-2">
              <input type="checkbox" name={`platform_${p}`} defaultChecked={r.platforms?.includes(p)} />{" "}
              {PLATFORM_NAMES[p]}
            </label>
          ))}
        </div>
        <p className="mt-1 text-[12.5px] text-faint">None ticked: any platform.</p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Variants per product, at least">
          <input
            name="variants"
            inputMode="numeric"
            defaultValue={r.minVariantsPerProduct ?? ""}
            className={inputCls}
          />
        </Field>
        <Field label="Monthly orders, from">
          <input name="ordersMin" inputMode="numeric" defaultValue={r.monthlyOrders?.min ?? ""} className={inputCls} />
        </Field>
        <Field label="Monthly orders, up to">
          <input name="ordersMax" inputMode="numeric" defaultValue={r.monthlyOrders?.max ?? ""} className={inputCls} />
        </Field>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold">Typical order value, at least</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          {COUNTRIES.map((c) => (
            <label key={c} className="block text-[13px]">
              <span className="mb-1 block text-muted">
                {COUNTRY_NAMES[c]} ({c === "IN" ? "₹" : c === "AE" ? "AED" : "£"})
              </span>
              <input
                name={`aov_${c}`}
                inputMode="numeric"
                defaultValue={r.minOrderValue?.[c] ?? ""}
                className={inputCls}
              />
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex items-center gap-2 text-[13.5px]">
        <input type="checkbox" name="marketplace" defaultChecked={r.needsMarketplace} /> Must also sell on a marketplace
        (Amazon, Flipkart, Noon…)
      </label>

      <Field label="Signals to look for" hint="One per line. The research agent looks for these; they do not filter.">
        <textarea name="signals" defaultValue={r.requiredSignals?.join("\n")} className={textareaCls} />
      </Field>
      <Field label="Reasons to leave a brand out" hint="One per line, in words, for the agents.">
        <textarea name="exclude" defaultValue={r.exclude?.join("\n")} className={textareaCls} />
      </Field>
      <Field label="Never contact these domains" hint="One per line: existing clients, partners, competitors.">
        <textarea name="excludeDomains" defaultValue={r.excludeDomains?.join("\n")} className={textareaCls} />
      </Field>
      <Field label="Who to contact, in order" hint="Separated by commas, for example Founder, Head of e-commerce.">
        <input name="roles" defaultValue={r.targetRoles?.join(", ")} className={inputCls} />
      </Field>
      <Field label="Notes for the agents">
        <textarea name="notes" maxLength={2000} defaultValue={r.notes} className={textareaCls} />
      </Field>
      <label className="flex items-center gap-2 text-[13.5px]">
        <input type="checkbox" name="active" defaultChecked={icp?.active ?? true} /> Active (agents use it)
      </label>

      <div className="rounded-lg border border-line bg-canvas px-4 py-3">
        <Button type="button" size="sm" onClick={check} disabled={checking}>
          {checking ? "Checking…" : "Check matches"}
        </Button>
        {preview ? (
          <PreviewResult preview={preview} />
        ) : (
          <p className="mt-2 text-[13px] text-muted">See how many brands in the database fit, before you save.</p>
        )}
      </div>

      <ErrorLine error={error} />
      <FormButtons pending={pending} onCancel={onDone} label={icp ? "Save ICP" : "Add ICP"} />
    </form>
  );
}

function PreviewResult({ preview: p }: { preview: MatchPreview }) {
  return (
    <div className="mt-3 space-y-2 text-[13.5px]" role="status">
      <p>
        <strong>{p.matching}</strong> of {p.total} brands fit.
        {p.matchingWithUnknowns > 0 &&
          ` For ${p.matchingWithUnknowns} of them some facts are not known yet; research will check those.`}
      </p>
      {p.examples.length > 0 && <p className="text-muted">For example: {p.examples.map((e) => e.name).join(", ")}.</p>}
      {p.nearMisses.length > 0 && (
        <div>
          <p className="text-muted">Left out by one rule:</p>
          <ul className="mt-1 space-y-0.5">
            {p.nearMisses.map((m) => (
              <li key={m.companyId}>
                {m.name}: {m.failed[0]}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
