"use client";

import { useState } from "react";
import { Copy, RefreshCw, Sparkles } from "lucide-react";
import { Badge, Button, Field, PageHeader, Panel, cx, inputCls } from "@/components/ui";
import { OFFERS } from "@/lib/mock-data";
import type { Offer } from "@/lib/types";

const TYPES = ["LinkedIn post", "Instagram caption", "Proposal outline", "Content brief"] as const;
type T = (typeof TYPES)[number];

const SAMPLES: Record<T, Record<Offer, string>> = {
  "LinkedIn post": {
    configurator:
      "A sofa that comes in 14 fabrics and 4 leg finishes has 56 versions. Most furniture sites show two photos.\n\nThat gap is where returns come from. Shoppers guess, then send it back.\n\nWe built a configurator for a sofa brand where each choice updates the 3D model instantly, and AR puts it in the customer's living room before they pay.\n\nIf your catalogue has more variants than photos, it's worth a look. Happy to share the demo.",
    site3d:
      "Launch pages have about three seconds to earn a scroll.\n\nFor a watch launch we replaced the hero photo with a model you can turn, open and zoom into the movement. Same Shopify checkout underneath.\n\nIf you have a launch planned for 2027, start the site eight weeks out, not two.",
    automation:
      "Cash on delivery is still how a big share of Indian D2C orders are paid. It's also where return-to-origin costs pile up.\n\nOne fix that works: confirm every COD order on WhatsApp before it ships. A quick yes, or the order is held.\n\nWe set this up alongside order and stock sync for brands selling on their own site, Amazon and Flipkart at once.",
  },
  "Instagram caption": {
    configurator:
      "Pick the fabric. Pick the legs. See it in your room before it ships. 3D configurators for furniture brands, built by Xyratek.",
    site3d: "Turn it, open it, zoom in. A launch page that people actually play with.",
    automation: "Orders in, stock synced, COD confirmed on WhatsApp. The boring parts of D2C, done for you.",
  },
  "Proposal outline": {
    configurator:
      "1. What we heard: variant-heavy range, returns on finishes\n2. The configurator: materials, finishes, AR view on mobile\n3. How it fits your Shopify store\n4. Timeline: 6–8 weeks, 3 milestones\n5. Investment and what's included\n6. How we'll measure it: add-to-cart, returns, time on page",
    site3d:
      "1. Launch goals and dates\n2. Concept: hero product in 3D\n3. Pages and interactions\n4. Performance budget for mobile\n5. Timeline and investment",
    automation:
      "1. Current order flow and manual steps\n2. Channels to sync\n3. COD confirmation flow on WhatsApp\n4. Dashboard and alerts\n5. Rollout plan and investment",
  },
  "Content brief": {
    configurator:
      "Goal: inbound leads from furniture and jewellery brands.\nFormat: 60-second screen recording of the sofa configurator, plus a carousel of before and after product pages.\nAudience: founders and heads of e-commerce in India and the UK.\nCall to action: request a demo on your own product.",
    site3d:
      "Goal: show craft to premium brands.\nFormat: short video walkthrough of an interactive launch page.\nAudience: UAE and UK brand and marketing leads.",
    automation:
      "Goal: inbound from multi-channel brands.\nFormat: one-page explainer with a COD confirmation flow diagram.\nAudience: founders and ops heads in India and the UAE.",
  },
};

export default function Content() {
  const [type, setType] = useState<T>("LinkedIn post");
  const [offer, setOffer] = useState<Offer>("configurator");
  const [text, setText] = useState(SAMPLES["LinkedIn post"].configurator);
  const [notice, setNotice] = useState<string | null>(null);

  const generate = (t: T = type, o: Offer = offer) => setText(SAMPLES[t][o]);
  const flash = (m: string) => {
    setNotice(m);
    setTimeout(() => setNotice(null), 2200);
  };

  return (
    <>
      <PageHeader
        guide="content"
        title="Content studio"
        description="Posts, proposals and briefs written from your service sheets and campaign results. Nothing is published without a person."
      />
      <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
        <Panel title="What to write">
          <div className="space-y-5">
            <Field label="Type">
              <div className="grid grid-cols-2 gap-2">
                {TYPES.map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      setType(t);
                      generate(t, offer);
                    }}
                    className={cx(
                      "h-10 rounded-lg border text-[13.5px] font-semibold",
                      type === t
                        ? "border-teal-600 bg-teal-50 text-teal-700"
                        : "border-line-strong text-muted hover:text-ink",
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Offer">
              <select
                className={inputCls}
                value={offer}
                onChange={(e) => {
                  const o = e.target.value as Offer;
                  setOffer(o);
                  generate(type, o);
                }}
              >
                {(Object.keys(OFFERS) as Offer[]).map((o) => (
                  <option key={o} value={o}>
                    {OFFERS[o].label}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Extra direction"
              hint="Optional. For example: mention the Coimbatore team, keep it under 120 words."
            >
              <textarea
                rows={3}
                className="w-full rounded-lg border border-line-strong p-3 text-[14px] focus:border-teal-500 focus:outline-none"
              />
            </Field>
            <Button variant="primary" className="w-full" onClick={() => generate()}>
              <Sparkles size={16} /> Write it
            </Button>
          </div>
        </Panel>

        <Panel title={type} action={<Badge tone="amber">Draft</Badge>}>
          <textarea
            aria-label="Generated content"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={16}
            className="w-full rounded-lg border border-line p-4 text-[15px] leading-[1.7] focus:border-teal-500 focus:outline-none"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => flash("Scheduled for Tuesday 10:30 on the Xyratek LinkedIn page")}>
              Schedule
            </Button>
            <Button onClick={() => flash("Copied")}>
              <Copy size={15} /> Copy
            </Button>
            <Button variant="ghost" onClick={() => generate()}>
              <RefreshCw size={15} /> Try another version
            </Button>
            <span className="ml-auto text-[12.5px] text-faint">{text.split(/\s+/).filter(Boolean).length} words</span>
          </div>
        </Panel>
      </div>
      {notice && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-3 text-[14px] font-medium text-white shadow-lg"
        >
          {notice}
        </div>
      )}
    </>
  );
}
