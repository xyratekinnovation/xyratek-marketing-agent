import { Plus } from "lucide-react";
import { Badge, Button, OfferDot, PageHeader, Panel } from "@/components/ui";
import { inrLakh } from "@/lib/mock-data";
import type { ServicesData } from "@/lib/services";

const ICP_RULES: Record<string, [string, string][]> = {
  configurator: [
    ["Categories", "Furniture, home decor, jewellery, eyewear, footwear, watches, kitchen"],
    ["Store", "Shopify, WooCommerce or Magento"],
    ["Catalogue", "4 or more variants per product"],
    ["Order value", "Above ₹5,000, AED 400 or £100"],
    ["Exclude", "Brands that already run a full configurator"],
  ],
  site3d: [
    ["Categories", "Watches, jewellery, beauty, footwear, premium decor"],
    ["Triggers", "Funding news, product launch, brand refresh, new marketing hire"],
    ["Site", "Template theme with a static hero"],
    ["Team size", "11–200"],
  ],
  automation: [
    ["Volume", "300–5,000 orders a month"],
    ["Channels", "Own store plus at least one marketplace or quick-commerce listing"],
    ["Signals", "COD offered, WhatsApp chat, hiring for operations or support"],
    ["Countries", "India first, then UAE"],
  ],
};

/** The Services and ICPs screen. Data comes from the API, or from sample data in the preview. */
export function ServicesView({ leadServices, otherServices, notice }: ServicesData) {
  return (
    <>
      <PageHeader
        title="Services and ICPs"
        description="What we sell and who we sell it to. The agents read this page: change it here and the next drafts change with it."
        actions={
          <Button variant="primary">
            <Plus size={16} /> Add service
          </Button>
        }
      />
      {notice && (
        <p role="status" className="mb-5 rounded-lg border border-line bg-canvas px-4 py-3 text-[13.5px] text-muted">
          {notice}
        </p>
      )}
      <div className="grid gap-5 xl:grid-cols-3">
        {leadServices.map((s) => (
          <Panel
            key={s.id}
            title={<OfferDot offer={s.offer} label={false} />}
            action={<Badge tone="teal">Lead offer</Badge>}
          >
            <h2 className="-mt-2 text-[18px] font-bold">{s.name}</h2>
            <div className="mt-1 text-[13px] text-muted">
              {s.startingAtInr ? `Projects from ${inrLakh(s.startingAtInr)}` : "Price on request"}
            </div>

            <h3 className="mt-5 text-[13px] font-semibold">Ideal customer</h3>
            <dl className="mt-2 space-y-2">
              {(ICP_RULES[s.offer] ?? []).map(([k, v]) => (
                <div key={k} className="grid grid-cols-[96px_1fr] gap-2 text-[13.5px]">
                  <dt className="text-muted">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>

            <h3 className="mt-5 text-[13px] font-semibold">Proof the agents may cite</h3>
            <ul className="mt-2 space-y-1.5 text-[13.5px]">
              {s.proof.map((p) => (
                <li key={p} className="flex gap-2">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />
                  {p}
                </li>
              ))}
            </ul>
            <div className="mt-5 flex gap-2">
              <Button size="sm">Edit service</Button>
              <Button size="sm" variant="ghost">
                Edit ICP
              </Button>
            </div>
          </Panel>
        ))}
      </div>

      <Panel title="Other services (not prospected until Phase 4)" className="mt-6">
        <ul className="flex flex-wrap gap-2">
          {otherServices.map((s) => (
            <li key={s} className="rounded-lg border border-line bg-canvas px-3 py-1.5 text-[13.5px] text-muted">
              {s}
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
