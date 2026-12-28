"use client";

import { useState } from "react";
import { FileSpreadsheet, Database } from "lucide-react";
import { Badge, Button, PageHeader, Panel, cx } from "@/components/ui";

const PREVIEW = [
  {
    name: "Teakline Studio",
    domain: "teaklinestudio.example",
    country: "India",
    result: "Duplicate: already in database",
  },
  { name: "Ivory Arch Interiors", domain: "ivoryarch.example", country: "UK", result: "New" },
  { name: "Sandstone Living", domain: "sandstoneliving.example", country: "UAE", result: "New" },
  { name: "Mitti & Moss", domain: "mittiandmoss.example", country: "India", result: "New" },
  { name: "Kiln Kitchenware", domain: "", country: "UK", result: "Missing website: skipped" },
];

export default function ImportPage() {
  const [source, setSource] = useState<"csv" | "provider">("csv");
  const [stage, setStage] = useState<"pick" | "preview" | "done">("pick");

  return (
    <>
      <PageHeader
        guide="import"
        title="Import leads"
        description="Bring in brands from a file or a data provider. Duplicates are matched by website, and every email is verified before it can be contacted."
      />
      <div className="mb-5 flex gap-2">
        {[
          { k: "csv" as const, label: "Upload a CSV", icon: FileSpreadsheet },
          { k: "provider" as const, label: "Search a data provider", icon: Database },
        ].map(({ k, label, icon: Icon }) => (
          <button
            key={k}
            onClick={() => {
              setSource(k);
              setStage("pick");
            }}
            className={cx(
              "flex h-10 items-center gap-2 rounded-lg px-4 text-[14px] font-semibold",
              source === k ? "bg-teal-900 text-white" : "bg-panel text-muted ring-1 ring-line hover:text-ink",
            )}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>

      {stage === "pick" && source === "csv" && (
        <Panel>
          <button
            onClick={() => setStage("preview")}
            className="flex w-full flex-col items-center justify-center rounded-[var(--radius-box)] border-2 border-dashed border-line-strong px-6 py-16 text-center hover:border-teal-500 hover:bg-teal-50/40"
          >
            <FileSpreadsheet size={28} className="text-teal-600" />
            <span className="mt-3 text-[16px] font-semibold">Drop a CSV here, or choose a file</span>
            <span className="mt-1 text-[13.5px] text-muted">
              Needs at least brand name and website. Country, category and contact columns are optional.
            </span>
            <span className="mt-4 text-[13px] font-semibold text-teal-700">Click to load a sample file</span>
          </button>
        </Panel>
      )}

      {stage === "pick" && source === "provider" && (
        <Panel title="Find brands">
          <div className="grid gap-3 md:grid-cols-4">
            <select className="h-10 rounded-lg border border-line-strong px-3 text-[14px]">
              <option>United Kingdom</option>
              <option>India</option>
              <option>UAE</option>
            </select>
            <select className="h-10 rounded-lg border border-line-strong px-3 text-[14px]">
              <option>Furniture</option>
              <option>Jewellery</option>
              <option>Fashion</option>
            </select>
            <select className="h-10 rounded-lg border border-line-strong px-3 text-[14px]">
              <option>11–200 employees</option>
              <option>1–10 employees</option>
            </select>
            <Button variant="primary" onClick={() => setStage("preview")}>
              Search
            </Button>
          </div>
          <p className="mt-3 text-[13px] text-muted">
            Searching is free. Revealing emails uses credits: about 1 per contact. Phone numbers are only revealed for
            tier A leads.
          </p>
        </Panel>
      )}

      {stage === "preview" && (
        <Panel title="Check before importing" pad={false}>
          <div className="grid grid-cols-2 gap-px border-b border-line bg-line sm:grid-cols-4">
            {[
              ["Rows", "214"],
              ["New brands", "171"],
              ["Duplicates", "38"],
              ["Skipped", "5"],
            ].map(([k, v]) => (
              <div key={k} className="bg-panel px-5 py-3">
                <div className="text-[12.5px] text-muted">{k}</div>
                <div className="tabular text-[20px] font-bold">{v}</div>
              </div>
            ))}
          </div>
          <table className="w-full text-[14px]">
            <tbody>
              {PREVIEW.map((r) => (
                <tr key={r.name} className="border-b border-line">
                  <td className="px-5 py-3 font-semibold">{r.name}</td>
                  <td className="px-3 py-3 text-muted">{r.domain || "—"}</td>
                  <td className="px-3 py-3 text-muted">{r.country}</td>
                  <td className="px-5 py-3">
                    <Badge tone={r.result === "New" ? "good" : r.result.startsWith("Duplicate") ? "neutral" : "amber"}>
                      {r.result}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center gap-3 px-5 py-4">
            <span className="text-[13.5px] text-muted">
              Estimated cost: 171 email reveals and 171 verifications, about ₹1,900.
            </span>
            <span className="flex-1" />
            <Button variant="ghost" onClick={() => setStage("pick")}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => setStage("done")}>
              Import 171 brands
            </Button>
          </div>
        </Panel>
      )}

      {stage === "done" && (
        <Panel>
          <p className="text-[15px]">
            171 brands imported. The Research agent is reading their storefronts now; scores appear in Leads within
            about 20 minutes.
          </p>
          <Button className="mt-4" onClick={() => setStage("pick")}>
            Import more
          </Button>
        </Panel>
      )}
    </>
  );
}
