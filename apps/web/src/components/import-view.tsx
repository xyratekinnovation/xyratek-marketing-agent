"use client";

import type { Schemas } from "@xyratek/api-client";
import { CheckCircle2, Download, FileSpreadsheet, Info } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { can, useAccount } from "@/components/account";
import { Term } from "@/components/help";
import { Badge, Button, ButtonLink, cx, Field, inputCls, PageHeader, Panel } from "@/components/ui";

type Preview = Schemas["PreviewResponse"];
type Result = Schemas["ImportResponse"];
type Request = Schemas["ImportBody"];
type Mapping = NonNullable<Request["mapping"]>;
type Country = "IN" | "AE" | "GB";

export interface ImportEditor {
  preview: (body: Request) => Promise<{ data?: Preview; error?: string }>;
  run: (body: Request) => Promise<{ data?: Result; error?: string }>;
}

const MAX_BYTES = 4_000_000;
const TEMPLATE = [
  "Brand name,Website,Country,City,Category,Store platform,Contact name,Contact job title,Contact email",
  "Example Furniture Co,examplefurniture.example,India,Bengaluru,Furniture,Shopify,Asha Rao,Founder,asha@examplefurniture.example",
].join("\r\n");

const STATUS: Record<string, { text: string; tone: "good" | "neutral" | "teal" | "amber" }> = {
  new: { text: "New brand", tone: "good" },
  existing: { text: "Already in the system", tone: "neutral" },
  merged: { text: "Same brand as an earlier row", tone: "teal" },
  skipped: { text: "Skipped", tone: "amber" },
};

/** Import leads from a CSV: choose a file, check exactly what will happen, then import. */
export function ImportView({ editor }: { editor?: ImportEditor }) {
  const account = useAccount();
  const canImport = Boolean(editor && can(account?.role, "edit_targeting"));
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [sourceNote, setSourceNote] = useState("");
  const [defaultCountry, setDefaultCountry] = useState<Country | "">("");
  const [ukCorporate, setUkCorporate] = useState(false);
  const [mapping, setMapping] = useState<Mapping>();
  const [preview, setPreview] = useState<Preview>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const [pending, start] = useTransition();

  const body = (m?: Mapping): Request | null =>
    file
      ? {
          fileName: file.name,
          csv: file.text,
          sourceNote,
          mapping: m,
          defaultCountry: defaultCountry || null,
          ukCorporate,
        }
      : null;

  async function choose(f: File | undefined) {
    setError(undefined);
    setPreview(undefined);
    setMapping(undefined);
    if (!f) return;
    if (!/\.(csv|txt)$/i.test(f.name))
      return setError("Choose a .csv file. In Excel or Google Sheets: File, then Download or Save as, then CSV.");
    if (f.size > MAX_BYTES) return setError("The file is larger than 4 MB. Split it into smaller files.");
    setFile({ name: f.name, text: await f.text() });
  }

  function check(m?: Mapping) {
    const b = body(m);
    if (!b || !editor) return;
    if (sourceNote.trim().length < 3) return setError("Say where this list came from first.");
    setError(undefined);
    start(async () => {
      const r = await editor.preview(b);
      if (r.error) return setError(r.error);
      setPreview(r.data);
      setMapping(r.data!.mapping);
    });
  }

  function run() {
    const b = body(mapping);
    if (!b || !editor) return;
    start(async () => {
      const r = await editor.run(b);
      if (r.error) return setError(r.error);
      setResult(r.data);
    });
  }

  function reset() {
    setFile(undefined);
    setPreview(undefined);
    setMapping(undefined);
    setResult(undefined);
    setError(undefined);
    if (fileInput.current) fileInput.current.value = "";
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "leads-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const header = (
    <PageHeader
      guide="import"
      title="Import leads"
      description="Bring in brands from a spreadsheet. You see exactly what will happen before anything is saved. Brands are matched by website, so nothing is added twice."
      actions={
        <Button onClick={downloadTemplate}>
          <Download size={16} /> Download a template
        </Button>
      }
    />
  );

  if (!canImport) {
    return (
      <>
        {header}
        <Panel>
          <p className="text-[14px] text-muted">
            {editor
              ? "Only admins and growth managers can import leads. Ask one of them, or download the template to prepare a file."
              : "Importing needs sign-in and the API. In this preview, download the template to see the columns."}
          </p>
        </Panel>
      </>
    );
  }

  if (result) {
    const s = result.summary;
    return (
      <>
        {header}
        <Panel>
          <div className="flex items-start gap-3">
            <CheckCircle2 size={22} className="mt-0.5 shrink-0 text-good" aria-hidden />
            <div>
              <p className="text-[16px] font-semibold">
                Imported {s.newBrands} new {s.newBrands === 1 ? "brand" : "brands"} and {s.newContacts}{" "}
                {s.newContacts === 1 ? "contact" : "contacts"}.
              </p>
              <ul className="mt-2 space-y-1 text-[14px] text-muted">
                {s.existingBrands > 0 && (
                  <li>
                    {s.existingBrands} already in the system
                    {result.updatedBrands > 0 && `; blank details filled in for ${result.updatedBrands}`}.
                  </li>
                )}
                {s.skipped > 0 && <li>{s.skipped} rows skipped.</li>}
                {s.blockedContacts > 0 && (
                  <li>
                    {s.blockedContacts} UK {s.blockedContacts === 1 ? "contact" : "contacts"} saved but blocked until
                    consent is recorded.
                  </li>
                )}
                <li>New brands show as Discovered. Research and scores come once those agents are built.</li>
              </ul>
              <div className="mt-4 flex gap-2">
                <ButtonLink href="/leads?sort=newest" variant="primary">
                  See them in Leads
                </ButtonLink>
                <Button onClick={reset}>Import another file</Button>
              </div>
            </div>
          </div>
        </Panel>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Panel title="1. Choose the file">
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv,.txt"
              className="sr-only"
              id="import-file"
              onChange={(e) => void choose(e.target.files?.[0])}
            />
            <label
              htmlFor="import-file"
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void choose(e.dataTransfer.files[0]);
              }}
              className={cx(
                "flex w-full cursor-pointer flex-col items-center justify-center rounded-[var(--radius-box)] border-2 border-dashed px-6 py-10 text-center",
                dragging
                  ? "border-teal-500 bg-teal-50/60"
                  : "border-line-strong hover:border-teal-500 hover:bg-teal-50/40",
              )}
            >
              <FileSpreadsheet size={28} className="text-teal-600" aria-hidden />
              {file ? (
                <>
                  <span className="mt-3 text-[16px] font-semibold">{file.name}</span>
                  <span className="mt-1 text-[13.5px] text-muted">Click to choose a different file</span>
                </>
              ) : (
                <>
                  <span className="mt-3 text-[16px] font-semibold">Drop a CSV here, or click to choose a file</span>
                  <span className="mt-1 text-[13.5px] text-muted">
                    Needs a brand name and a website for each row. Up to 5,000 rows.
                  </span>
                </>
              )}
            </label>
          </Panel>

          <Panel title="2. Tell us about the list">
            <div className="space-y-4">
              <Field
                label="Where did this list come from?"
                hint="For example: “Trade fair visitors, Mumbai, Dec 2026” or “Apollo export, furniture UK”. Saved with every contact, in case someone asks how we got their details."
              >
                <input
                  value={sourceNote}
                  onChange={(e) => setSourceNote(e.target.value)}
                  maxLength={300}
                  className={inputCls}
                />
              </Field>
              <Field label="Country for rows with no country" hint="Leave empty to skip rows without a country.">
                <select
                  value={defaultCountry}
                  onChange={(e) => setDefaultCountry(e.target.value as Country | "")}
                  className={cx(inputCls, "max-w-[240px]")}
                >
                  <option value="">None: skip those rows</option>
                  <option value="IN">India</option>
                  <option value="AE">UAE</option>
                  <option value="GB">United Kingdom</option>
                </select>
              </Field>
              <label className="flex items-start gap-2 text-[14px]">
                <input
                  type="checkbox"
                  checked={ukCorporate}
                  onChange={(e) => setUkCorporate(e.target.checked)}
                  className="mt-1 accent-teal-600"
                />
                <span>
                  The UK contacts in this file work for limited companies, at their work email.
                  <span className="block text-[13px] text-muted">
                    UK rules allow business email to people at limited companies. Sole traders and partnerships need
                    consent first, so without this tick every UK contact is saved as blocked. Personal addresses (Gmail
                    and so on) are always blocked in the UK. If unsure, leave it unticked.
                  </span>
                </span>
              </label>
            </div>
            {error && (
              <p role="alert" className="mt-4 text-[14px] text-bad">
                {error}
              </p>
            )}
            <div className="mt-5">
              <Button variant="primary" onClick={() => check(mapping)} disabled={!file || pending}>
                {pending && !preview ? "Checking…" : preview ? "Check again" : "Check the file"}
              </Button>
              <span className="ml-3 text-[13px] text-muted">Nothing is saved until you press Import.</span>
            </div>
          </Panel>

          {preview && mapping && (
            <PreviewPanel
              preview={preview}
              mapping={mapping}
              pending={pending}
              onMapping={(m) => {
                setMapping(m);
                check(m);
              }}
              onImport={run}
              onCancel={reset}
            />
          )}
        </div>

        <Panel title="Good to know" className="self-start">
          <ul className="space-y-3 text-[13.5px]">
            {[
              "Brands are matched by website. A brand already in the system is not added again; only its blank details are filled in.",
              "Rows without a website, outside India, the UAE and the UK, or on the do-not-contact list are skipped, with the reason shown.",
              "Emails are checked before anyone is contacted. New contacts start as “Not verified yet”.",
              "Every import is recorded: who, when, which file and how many rows. The rows themselves are not copied into the record.",
            ].map((t) => (
              <li key={t} className="flex gap-2">
                <Info size={15} className="mt-0.5 shrink-0 text-teal-700" aria-hidden />
                {t}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13px] text-muted">
            Searching Apollo for new brands comes with automatic lead discovery (PR 15).
          </p>
        </Panel>
      </div>
    </>
  );
}

function PreviewPanel({
  preview: p,
  mapping,
  pending,
  onMapping,
  onImport,
  onCancel,
}: {
  preview: Preview;
  mapping: Mapping;
  pending: boolean;
  onMapping: (m: Mapping) => void;
  onImport: () => void;
  onCancel: () => void;
}) {
  const s = p.summary;
  const brands = s.newBrands + s.existingBrands;
  return (
    <>
      <Panel title="3. Check the columns">
        <p className="-mt-1 mb-4 text-[13.5px] text-muted">
          We guessed which column holds what. Change any that are wrong; the check runs again.
        </p>
        <div className="grid gap-4 md:grid-cols-3">
          {p.fields.map((f) => {
            const col = mapping[f.field as keyof Mapping];
            return (
              <label key={f.field} className="block text-[13px]">
                <span className="mb-1 block font-semibold">
                  {f.label}
                  {f.required && <span className="text-bad"> *</span>}
                </span>
                <select
                  value={col ?? ""}
                  disabled={pending}
                  onChange={(e) =>
                    onMapping({ ...mapping, [f.field]: e.target.value === "" ? null : Number(e.target.value) })
                  }
                  className={cx(inputCls, "h-9 text-[13.5px]")}
                >
                  <option value="">Not in this file</option>
                  {p.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </select>
                {col != null && p.sample[0]?.[col] && (
                  <span className="mt-1 block truncate text-[12px] text-faint">e.g. {p.sample[0][col]}</span>
                )}
              </label>
            );
          })}
        </div>
      </Panel>

      <Panel title="4. Check what will happen" pad={false}>
        <div className="grid grid-cols-2 gap-px border-b border-line bg-line sm:grid-cols-5">
          {[
            ["Rows", s.rows],
            ["New brands", s.newBrands],
            ["Already in the system", s.existingBrands],
            ["New contacts", s.newContacts],
            ["Skipped rows", s.skipped],
          ].map(([k, v]) => (
            <div key={k} className="bg-panel px-5 py-3">
              <div className="text-[12.5px] text-muted">{k}</div>
              <div className="tabular text-[20px] font-bold">{v}</div>
            </div>
          ))}
        </div>
        {s.blockedContacts > 0 && (
          <p className="border-b border-line bg-amber-50 px-5 py-2.5 text-[13.5px] text-amber-700">
            {s.blockedContacts} UK {s.blockedContacts === 1 ? "contact" : "contacts"} will be saved as{" "}
            <Term k="lawfulBasis">blocked until consent</Term>. Nobody will email them.
          </p>
        )}
        <div className="max-h-[480px] overflow-y-auto">
          <table className="w-full text-[14px]">
            <thead className="sticky top-0 bg-panel">
              <tr className="border-b border-line text-left text-[12.5px] text-muted">
                <th className="px-5 py-2.5 font-semibold">Row</th>
                <th className="px-3 py-2.5 font-semibold">Brand</th>
                <th className="px-3 py-2.5 font-semibold">Website</th>
                <th className="px-3 py-2.5 font-semibold">Result</th>
              </tr>
            </thead>
            <tbody>
              {p.rows.map((r) => (
                <tr key={r.row} className="border-b border-line last:border-0 align-top">
                  <td className="tabular px-5 py-2.5 text-faint">{r.row}</td>
                  <td className="px-3 py-2.5 font-semibold">{r.name}</td>
                  <td className="px-3 py-2.5 text-muted">{r.domain ?? "–"}</td>
                  <td className="px-3 py-2.5">
                    <Badge tone={STATUS[r.status]?.tone ?? "neutral"}>{STATUS[r.status]?.text ?? r.status}</Badge>
                    {(r.reason ?? r.note) && <div className="mt-1 text-[13px] text-muted">{r.reason ?? r.note}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {s.rows > p.rows.length && (
            <p className="px-5 py-3 text-[13px] text-muted">
              Showing {p.rows.length} of {s.rows} rows: skipped rows and rows with notes first.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-4">
          <span className="text-[13.5px] text-muted">
            {brands === 0 ? "Nothing to import: every row is skipped." : "Check the skipped rows before importing."}
          </span>
          <span className="flex-1" />
          <Button variant="ghost" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" onClick={onImport} disabled={pending || brands === 0}>
            {pending
              ? "Working…"
              : s.newBrands > 0
                ? `Import ${s.newBrands} new ${s.newBrands === 1 ? "brand" : "brands"}`
                : `Update ${s.existingBrands} ${s.existingBrands === 1 ? "brand" : "brands"}`}
          </Button>
        </div>
      </Panel>
    </>
  );
}
