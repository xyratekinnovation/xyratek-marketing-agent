// Sample data shared by the web mock and the database seed. Every brand, person and domain here is
// fictional; real brands and people never go into the repo. This file is the package entry point and
// imports only types, so Next.js, tsx and tsc can all load it as source.
export type * from "./types.js";
import type {
  AgentRun,
  Campaign,
  Company,
  Contact,
  Country,
  Deal,
  Draft,
  LeadStatus,
  Offer,
  Reply,
  SampleIcpRules,
  Signal,
  Tier,
} from "./types.js";

/* ---------- deterministic random so every build shows the same data ---------- */
let seed = 20261210;
function rnd() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const pick = <T>(arr: readonly T[]) => arr[Math.floor(rnd() * arr.length)];
const between = (lo: number, hi: number) => Math.round(lo + rnd() * (hi - lo));
const clamp = (n: number) => Math.max(5, Math.min(98, n));

export const OFFERS: Record<Offer, { label: string; short: string; color: string; pitch: string }> = {
  configurator: {
    label: "3D product configurator",
    short: "Configurator",
    color: "var(--color-offer-config)",
    pitch: "Shoppers see the exact variant in 3D and AR before buying.",
  },
  site3d: {
    label: "3D / interactive website",
    short: "3D website",
    color: "var(--color-offer-site)",
    pitch: "A launch-ready site built around the hero product in 3D.",
  },
  automation: {
    label: "E-commerce automation",
    short: "Automation",
    color: "var(--color-offer-auto)",
    pitch: "Orders, inventory, COD checks and carts handled automatically.",
  },
};

export const COUNTRIES: Record<Country, { name: string; currency: string; symbol: string; toInr: number }> = {
  IN: { name: "India", currency: "INR", symbol: "₹", toInr: 1 },
  AE: { name: "UAE", currency: "AED", symbol: "AED ", toInr: 24 },
  GB: { name: "United Kingdom", currency: "GBP", symbol: "£", toInr: 112 },
};

export const STATUS_LABEL: Record<LeadStatus, string> = {
  discovered: "Discovered",
  researched: "Researched",
  qualified: "Qualified",
  drafted: "Draft ready",
  approved: "Approved",
  in_sequence: "In sequence",
  replied: "Replied",
  meeting: "Meeting",
  closed: "Closed",
};

const CITIES: Record<Country, string[]> = {
  IN: ["Bengaluru", "Mumbai", "Delhi NCR", "Coimbatore", "Chennai", "Pune"],
  AE: ["Dubai", "Abu Dhabi", "Sharjah"],
  GB: ["London", "Manchester", "Birmingham", "Bristol"],
};

const MARKETPLACES: Record<Country, string[]> = {
  IN: ["Amazon.in", "Flipkart", "Myntra", "Nykaa", "Blinkit", "Zepto"],
  AE: ["Amazon.ae", "Noon"],
  GB: ["Amazon.co.uk", "Etsy", "Not On The High Street"],
};

type Cat = {
  name: string;
  bias: Record<Offer, number>;
  aov: Record<Country, [number, number]>;
  variants: [number, number];
};
const CATEGORIES: Cat[] = [
  {
    name: "Furniture",
    bias: { configurator: 30, site3d: 8, automation: 0 },
    aov: { IN: [18000, 65000], AE: [1800, 6000], GB: [450, 1600] },
    variants: [8, 40],
  },
  {
    name: "Home decor",
    bias: { configurator: 18, site3d: 10, automation: 4 },
    aov: { IN: [2500, 9000], AE: [250, 900], GB: [60, 220] },
    variants: [4, 16],
  },
  {
    name: "Jewellery",
    bias: { configurator: 28, site3d: 14, automation: 0 },
    aov: { IN: [6000, 45000], AE: [900, 5000], GB: [120, 900] },
    variants: [6, 30],
  },
  {
    name: "Eyewear",
    bias: { configurator: 26, site3d: 6, automation: 4 },
    aov: { IN: [2500, 8000], AE: [400, 1200], GB: [90, 260] },
    variants: [6, 18],
  },
  {
    name: "Footwear",
    bias: { configurator: 20, site3d: 10, automation: 10 },
    aov: { IN: [3000, 9000], AE: [300, 900], GB: [80, 220] },
    variants: [8, 24],
  },
  {
    name: "Watches",
    bias: { configurator: 24, site3d: 16, automation: 0 },
    aov: { IN: [8000, 40000], AE: [1200, 6000], GB: [180, 900] },
    variants: [5, 20],
  },
  {
    name: "Fashion",
    bias: { configurator: 0, site3d: 8, automation: 24 },
    aov: { IN: [1500, 4500], AE: [200, 600], GB: [45, 140] },
    variants: [3, 10],
  },
  {
    name: "Beauty and skincare",
    bias: { configurator: 0, site3d: 10, automation: 26 },
    aov: { IN: [800, 2500], AE: [150, 450], GB: [30, 90] },
    variants: [1, 4],
  },
  {
    name: "Food and beverage",
    bias: { configurator: 0, site3d: 4, automation: 28 },
    aov: { IN: [600, 1800], AE: [120, 350], GB: [25, 70] },
    variants: [1, 3],
  },
  {
    name: "Kitchen and appliances",
    bias: { configurator: 16, site3d: 8, automation: 14 },
    aov: { IN: [4000, 25000], AE: [500, 2500], GB: [90, 600] },
    variants: [3, 12],
  },
];

const BRANDS: [string, Country, number][] = [
  ["Teakline Studio", "IN", 0],
  ["Kora Living", "IN", 1],
  ["Aaravi Jewels", "IN", 2],
  ["Lensmith", "IN", 3],
  ["Padukaa Co.", "IN", 4],
  ["Tikka Time", "IN", 5],
  ["Neelam Threads", "IN", 6],
  ["Haldi Skin Lab", "IN", 7],
  ["Masala Morrow", "IN", 8],
  ["Tawa & Co.", "IN", 9],
  ["Mehrab Homes", "IN", 0],
  ["Sutra Sole", "IN", 4],
  ["Chakra Frames", "IN", 3],
  ["Velvet Monsoon", "IN", 6],
  ["Kesar Glow", "IN", 7],
  ["Brew Ghat", "IN", 8],
  ["Rangoli Rooms", "IN", 1],
  ["Swarna Lane", "IN", 2],
  ["Dune & Oud Living", "AE", 0],
  ["Falcon Frames", "AE", 3],
  ["Qamar Jewellery House", "AE", 2],
  ["Saffron Courtyard", "AE", 1],
  ["Marina Kicks", "AE", 4],
  ["Noor Skin Atelier", "AE", 7],
  ["Date Palm Pantry", "AE", 8],
  ["Sahra Timepieces", "AE", 5],
  ["Majlis Modern", "AE", 0],
  ["Abaya Studio Nine", "AE", 6],
  ["Copper Kettle Co.", "AE", 9],
  ["Oakhurst & Fern", "GB", 0],
  ["Little Brick Lamps", "GB", 1],
  ["Hallmark Lane Rings", "GB", 2],
  ["Specs of Shoreditch", "GB", 3],
  ["Northern Last", "GB", 4],
  ["Greenwich Dial", "GB", 5],
  ["Wren & Wool", "GB", 6],
  ["Moorland Botanics", "GB", 7],
  ["Peckham Pantry", "GB", 8],
  ["Hob & Hearth", "GB", 9],
  ["Canal Side Sofas", "GB", 0],
  ["Brindle Eyewear", "GB", 3],
  ["Folk & Filigree", "GB", 2],
  ["Tandoor Trail", "IN", 8],
  ["Hamsa Home", "AE", 1],
  ["Kite Runner Shoes", "IN", 4],
  ["Stitch Republic", "GB", 6],
  ["Lumen Loft", "IN", 1],
  ["Pearl Creek", "AE", 2],
];

const FIRST: Record<Country, string[]> = {
  IN: ["Ananya", "Rohan", "Meera", "Karthik", "Arjun", "Divya", "Vikram", "Nikhil", "Sneha", "Aditya"],
  AE: ["Omar", "Layla", "Hamdan", "Fatima", "Sara", "Imran", "Aisha", "Rashid", "Priyanka", "Daniel"],
  GB: ["Oliver", "Amelia", "Harry", "Isla", "George", "Charlotte", "Sophie", "James", "Priya", "Tom"],
};
const LAST: Record<Country, string[]> = {
  IN: ["Iyer", "Mehta", "Nair", "Sharma", "Reddy", "Kapoor", "Menon", "Kumar", "Das", "Varma"],
  AE: ["Al Mansoori", "Haddad", "Rahman", "Al Suwaidi", "Khan", "Nasser", "Pillai", "Fernandes"],
  GB: ["Clarke", "Hughes", "Walsh", "Turner", "Bennett", "Shaw", "Patel", "Evans"],
};
const TITLES = [
  "Founder",
  "Co-founder and CEO",
  "Head of E-commerce",
  "Head of Growth",
  "Marketing Director",
  "Head of Operations",
  "Digital Lead",
];
const OWNERS = ["Priya S.", "Karthik R.", "Divya M."];

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "");

function makeSignals(
  c: Omit<
    Company,
    "signals" | "fit" | "tier" | "recommended" | "contacts" | "status" | "lastTouch" | "owner" | "addedOn"
  >,
): Signal[] {
  const base = `https://${c.domain}`;
  const d = (n: number) => `2026-12-${String(10 - n).padStart(2, "0")}`;
  const s: Signal[] = [
    {
      label: `Runs on ${c.platform}`,
      detail: `Storefront theme and checkout scripts identify ${c.platform}.`,
      source: base,
      seen: d(between(0, 6)),
      supports: ["configurator", "automation"],
    },
    {
      label: `${c.skuCount} products, about ${c.variantsPerProduct} variants each`,
      detail: `Catalogue pages list colour, size or material options for most products.`,
      source: `${base}/collections/all`,
      seen: d(between(0, 6)),
      supports: ["configurator"],
    },
  ];
  if (!c.hasAR)
    s.push({
      label: "No 3D or AR viewer",
      detail: "Product pages use flat photos only; no model-viewer or AR quick look found.",
      source: `${base}/products`,
      seen: d(between(0, 6)),
      supports: ["configurator", "site3d"],
    });
  if (c.marketplaces.length)
    s.push({
      label: `Sells on ${c.marketplaces.join(", ")}`,
      detail: "Marketplace links in the footer and brand listings found under the same name.",
      source: base,
      seen: d(between(0, 6)),
      supports: ["automation"],
    });
  if (c.cod)
    s.push({
      label: "Cash on delivery offered",
      detail: "Checkout and FAQ mention COD; no order-confirmation step visible.",
      source: `${base}/pages/faq`,
      seen: d(between(0, 6)),
      supports: ["automation"],
    });
  if (c.whatsapp)
    s.push({
      label: "WhatsApp chat button",
      detail: "Floating WhatsApp click-to-chat link; replies appear to be manual.",
      source: base,
      seen: d(between(0, 6)),
      supports: ["automation"],
    });
  if (rnd() > 0.6)
    s.push({
      label: "Template theme, little brand motion",
      detail: "Default theme layout with stock sections; hero is a static image.",
      source: base,
      seen: d(between(0, 6)),
      supports: ["site3d"],
    });
  if (rnd() > 0.72)
    s.push({
      label: "Hiring an operations executive",
      detail: "Careers page lists a role for order processing and returns.",
      source: `${base}/pages/careers`,
      seen: d(between(0, 6)),
      supports: ["automation"],
    });
  return s;
}

function basisFor(country: Country, i: number): Contact["basis"] {
  if (country === "GB" && i % 7 === 3) return "Blocked: consent required"; // sole trader / partnership
  return "Legitimate interest";
}

const STATUSES: LeadStatus[] = [
  "qualified",
  "qualified",
  "drafted",
  "drafted",
  "researched",
  "approved",
  "in_sequence",
  "in_sequence",
  "replied",
  "meeting",
  "discovered",
  "closed",
];

export const companies: Company[] = BRANDS.map(([name, country, catIdx], i) => {
  const cat = CATEGORIES[catIdx];
  const [lo, hi] = cat.aov[country];
  const platform = pick(["Shopify", "Shopify", "Shopify", "WooCommerce", "Magento", "Custom"] as const);
  const domain = `${slug(name)}.example`;
  const marketplaces = MARKETPLACES[country].filter(() => rnd() > 0.55).slice(0, 3);
  const partial = {
    id: `co_${String(i + 1).padStart(3, "0")}`,
    name,
    domain,
    country,
    city: pick(CITIES[country]),
    category: cat.name,
    platform,
    skuCount: between(40, 900),
    variantsPerProduct: between(cat.variants[0], cat.variants[1]),
    aov: Math.round(between(lo, hi) / 10) * 10,
    monthlyOrders: between(250, 6000),
    employees: pick(["11–50", "11–50", "51–200", "1–10"]),
    marketplaces,
    hasAR: rnd() > 0.88,
    cod: country === "IN" ? rnd() > 0.25 : rnd() > 0.8,
    whatsapp: rnd() > 0.4,
  };
  const signals = makeSignals(partial);
  const fit: Record<Offer, number> = {
    configurator: clamp(
      between(20, 55) + cat.bias.configurator + (partial.hasAR ? -25 : 10) + Math.min(15, partial.variantsPerProduct),
    ),
    site3d: clamp(between(30, 62) + cat.bias.site3d + (signals.some((s) => s.label.startsWith("Template")) ? 16 : 0)),
    automation: clamp(
      between(20, 50) +
        cat.bias.automation +
        marketplaces.length * 6 +
        (partial.cod ? 10 : 0) +
        (partial.whatsapp ? 5 : 0),
    ),
  };
  const recommended = (Object.keys(fit) as Offer[]).sort((a, b) => fit[b] - fit[a])[0];
  const top = fit[recommended];
  const tier: Tier = top >= 80 ? "A" : top >= 62 ? "B" : "C";
  const contacts: Contact[] = Array.from({ length: between(1, 3) }, (_, k) => {
    const first = pick(FIRST[country]);
    const last = pick(LAST[country]);
    return {
      id: `ct_${i + 1}_${k + 1}`,
      name: `${first} ${last}`,
      title: k === 0 ? pick(TITLES.slice(0, 2)) : pick(TITLES.slice(2)),
      email: `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, "") + `@${domain}`,
      basis: basisFor(country, i + k),
      verified: rnd() > 0.12 ? "valid" : "risky",
    };
  });
  const status = STATUSES[i % STATUSES.length];
  return {
    ...partial,
    signals,
    fit,
    tier,
    recommended,
    contacts,
    status,
    lastTouch: ["in_sequence", "replied", "meeting", "closed", "approved"].includes(status)
      ? `2026-12-${String(between(1, 9)).padStart(2, "0")}`
      : null,
    owner: OWNERS[i % 3],
    addedOn: `2026-11-${String(between(10, 30)).padStart(2, "0")}`,
  };
});

export const companyById = (id: string) => companies.find((c) => c.id === id)!;

export function formatMoney(amount: number, country: Country) {
  const c = COUNTRIES[country];
  const locale = country === "IN" ? "en-IN" : "en-GB";
  return `${c.symbol}${amount.toLocaleString(locale)}`;
}
export const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
export const inrLakh = (n: number) => (n >= 100000 ? `₹${(n / 100000).toFixed(1)} L` : inr(n));

/* ---------- campaigns ---------- */
export const campaigns: Campaign[] = [
  {
    id: "cmp_1",
    name: "Configurator for furniture and jewellery",
    offer: "configurator",
    countries: ["IN", "GB"],
    categories: ["Furniture", "Jewellery", "Home decor"],
    status: "Active",
    leads: 186,
    sent: 312,
    replies: 21,
    positive: 9,
    meetings: 4,
    bounces: 4,
    complaints: 0,
    dailyCap: 60,
    startedOn: "2026-11-24",
    steps: [
      { day: 0, channel: "Email", label: "Intro with a 3D demo of a similar product" },
      { day: 3, channel: "LinkedIn task", label: "Connection note from founder" },
      { day: 6, channel: "Email", label: "Returns and conversion angle" },
      { day: 12, channel: "Email", label: "Short break-up note" },
    ],
  },
  {
    id: "cmp_2",
    name: "Automation for multi-channel brands",
    offer: "automation",
    countries: ["IN", "AE"],
    categories: ["Fashion", "Beauty and skincare", "Food and beverage"],
    status: "Active",
    leads: 240,
    sent: 401,
    replies: 34,
    positive: 13,
    meetings: 6,
    bounces: 7,
    complaints: 1,
    dailyCap: 80,
    startedOn: "2026-11-20",
    steps: [
      { day: 0, channel: "Email", label: "COD and RTO cost angle" },
      { day: 4, channel: "Email", label: "Order sync across marketplaces" },
      { day: 9, channel: "WhatsApp (opt-in)", label: "Only for leads who shared a number" },
      { day: 14, channel: "Email", label: "Case study and close" },
    ],
  },
  {
    id: "cmp_3",
    name: "3D sites for newly funded brands",
    offer: "site3d",
    countries: ["AE", "GB"],
    categories: ["Watches", "Footwear", "Beauty and skincare"],
    status: "Draft",
    leads: 74,
    sent: 0,
    replies: 0,
    positive: 0,
    meetings: 0,
    bounces: 0,
    complaints: 0,
    dailyCap: 40,
    startedOn: null,
    steps: [
      { day: 0, channel: "Email", label: "Launch story with interactive hero" },
      { day: 5, channel: "LinkedIn task", label: "Share a 20-second demo video" },
      { day: 10, channel: "Email", label: "Follow-up with timeline and scope" },
    ],
  },
];

/* ---------- drafts for the review queue ---------- */
function draftFor(c: Company, idx: number): Draft {
  const contact = c.contacts.find((x) => x.basis !== "Blocked: consent required") ?? c.contacts[0];
  const first = contact.name.split(" ")[0];
  const offer = c.recommended;
  const cited = c.signals
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.supports.includes(offer))
    .slice(0, 3)
    .map(({ i }) => i);
  const sig = (n: number) => c.signals[cited[n]]?.label.toLowerCase() ?? "";
  const bodies: Record<Offer, { subject: string; body: string }> = {
    configurator: {
      subject: `${c.name}: letting shoppers see every finish in 3D`,
      body: `Hi ${first},\n\nI was looking at ${c.name}'s ${c.category.toLowerCase()} range. With ${sig(1) || "this many options per product"}, shoppers have to imagine each finish from flat photos.\n\nWe build 3D product configurators for ${c.platform} stores. A shopper picks the material or colour and sees that exact piece, and can place it in their room or on their hand with AR on mobile. Brands usually use it to cut returns and lift add-to-cart on high-value items.\n\nWould a 2-minute demo built on one of your products be useful? I can send it over next week, no call needed.\n\nBest,\nPriya\nXyratek Innovation`,
    },
    site3d: {
      subject: `An interactive launch page for ${c.name}`,
      body: `Hi ${first},\n\n${c.name} has a strong product, but the site is ${sig(0) ? "running a fairly standard theme" : "fairly static"} and the hero is a still image.\n\nWe design 3D, interactive websites where the hero product can be turned, opened and explored in the browser. They load fast on mobile and plug into your existing ${c.platform} checkout.\n\nIf you have a launch or refresh planned for 2027, I'd be glad to share two recent builds and a rough timeline.\n\nBest,\nPriya\nXyratek Innovation`,
    },
    automation: {
      subject: `${c.name}: fewer manual order checks`,
      body: `Hi ${first},\n\nI noticed ${c.name} ${c.marketplaces.length ? `sells on ${c.marketplaces.join(", ")} as well as your own store` : "runs its own store"}${c.cod ? " and offers cash on delivery" : ""}.\n\nWe set up e-commerce automation for D2C brands: orders and stock kept in sync across every channel${c.cod ? ", COD orders confirmed on WhatsApp before dispatch to cut return-to-origin," : ","} and abandoned carts followed up automatically. It all shows on one dashboard.\n\nWould it help if I mapped out where the manual steps are in your current flow? It takes us about 20 minutes.\n\nBest,\nPriya\nXyratek Innovation`,
    },
  };
  const reasons: Record<Offer, string[]> = {
    configurator: [
      `Configurator fit ${c.fit.configurator}/100: variant-heavy ${c.category.toLowerCase()} catalogue on ${c.platform}.`,
      c.hasAR
        ? "Already has a basic 3D viewer, so the pitch is about configuration, not 3D itself."
        : "No 3D or AR viewer today, so the gap is visible to the founder.",
      `Order value around ${formatMoney(c.aov, c.country)} makes returns expensive.`,
    ],
    site3d: [
      `3D website fit ${c.fit.site3d}/100.`,
      "Storefront uses a template layout with a static hero.",
      "Premium category where brand presentation drives conversion.",
    ],
    automation: [
      `Automation fit ${c.fit.automation}/100 with about ${c.monthlyOrders.toLocaleString("en-IN")} orders a month.`,
      c.marketplaces.length
        ? `Sells on ${c.marketplaces.length + 1} channels, so stock and orders drift apart.`
        : "Single channel, so the angle is carts and customer follow-up.",
      c.cod ? "COD offered without a confirmation step." : "No COD, so lead with cart recovery and CRM.",
    ],
  };
  const t = bodies[offer];
  return {
    id: `dr_${idx + 1}`,
    companyId: c.id,
    contactId: contact.id,
    offer,
    campaignId: offer === "configurator" ? "cmp_1" : offer === "automation" ? "cmp_2" : "cmp_3",
    step: 1,
    channel: "Email",
    subject: t.subject,
    body: t.body,
    reasoning: reasons[offer],
    citedSignals: cited,
    model: "Claude Sonnet 5.5",
    costInr: Math.round((1.2 + rnd() * 2.4) * 10) / 10,
    createdAt: `2026-12-10T${String(between(8, 18)).padStart(2, "0")}:${String(between(0, 59)).padStart(2, "0")}:00`,
  };
}

// Interleave countries so the queue reflects all three launch markets.
const draftPool = companies.filter((c) => c.status === "drafted" || c.tier === "A");
const byCountry = (["IN", "GB", "AE"] as Country[]).map((k) => draftPool.filter((c) => c.country === k));
const interleaved: Company[] = [];
for (let i = 0; interleaved.length < 12 && i < 20; i++)
  byCountry.forEach((list) => list[i] && interleaved.length < 12 && interleaved.push(list[i]));
export const drafts: Draft[] = interleaved.map(draftFor);

/* ---------- inbox ---------- */
const replyTexts: { intent: Reply["intent"]; text: string }[] = [
  {
    intent: "Interested",
    text: "This is timely, we've been talking about AR for the new collection. Can you send the demo and some pricing ranges? Thursday afternoon works for a call too.",
  },
  {
    intent: "Question",
    text: "Does this work with our existing Shopify theme or do we need to rebuild the product pages?",
  },
  {
    intent: "Not now",
    text: "Thanks for reaching out. We're mid-way through a replatform, so please check back in March.",
  },
  {
    intent: "Wrong person",
    text: "I don't handle the website. Please speak to our head of digital, I've copied them here.",
  },
  {
    intent: "Interested",
    text: "COD returns are honestly our biggest headache right now. Let's talk, can you do Monday 11am GST?",
  },
  { intent: "Opt-out", text: "Please remove me from your list." },
  {
    intent: "Interested",
    text: "Saw the configurator example. How long would something like that take for around 40 sofas?",
  },
  {
    intent: "Question",
    text: "What does the WhatsApp confirmation flow cost per order? We do about 3k orders a month.",
  },
];
const replyCos = companies.filter((c) => ["replied", "meeting", "in_sequence"].includes(c.status)).slice(0, 8);
export const replies: Reply[] = replyTexts.map((r, i) => {
  const c = replyCos[i % replyCos.length];
  return {
    id: `rp_${i + 1}`,
    companyId: c.id,
    contactName: c.contacts[0].name,
    campaignId: c.recommended === "configurator" ? "cmp_1" : "cmp_2",
    receivedAt: `2026-12-${String(10 - Math.floor(i / 3)).padStart(2, "0")}T${String(9 + i).padStart(2, "0")}:15:00`,
    snippet: r.text.slice(0, 90),
    body: r.text,
    intent: r.intent,
    confidence: between(82, 98),
    read: i > 2,
  };
});

/* ---------- pipeline ---------- */
const dealCos = companies.filter((c) => c.tier !== "C").slice(0, 11);
const stages: Deal["stage"][] = [
  "Meeting booked",
  "Meeting booked",
  "Meeting booked",
  "Discovery done",
  "Discovery done",
  "Proposal sent",
  "Proposal sent",
  "Negotiation",
  "Won",
  "Won",
  "Lost",
];
const valueFor: Record<Offer, [number, number]> = {
  configurator: [350000, 1200000],
  site3d: [400000, 1500000],
  automation: [180000, 700000],
};
const nextSteps = [
  "Send demo on their product",
  "Discovery call",
  "Share scope and timeline",
  "Proposal review call",
  "Kick-off planning",
  "Ask for referral",
  "Close out",
];
export const deals: Deal[] = dealCos.map((c, i) => ({
  id: `dl_${i + 1}`,
  companyId: c.id,
  offer: c.recommended,
  stage: stages[i],
  valueInr: Math.round(between(...valueFor[c.recommended]) / 5000) * 5000,
  nextStep: nextSteps[i % nextSteps.length],
  due: `2026-12-${String(11 + (i % 12)).padStart(2, "0")}`,
}));

/* ---------- agent runs ---------- */
export const agentRuns: AgentRun[] = [
  {
    id: "run_9012",
    agent: "Research",
    target: "Lumen Loft",
    status: "Running",
    startedAt: "2026-12-10T18:52:00",
    durationSec: 41,
    model: "Claude Haiku 5.5",
    tokens: 18400,
    costInr: 0.9,
    note: "Reading 14 product pages",
  },
  {
    id: "run_9011",
    agent: "Content",
    target: "Kora Living",
    status: "Waiting for approval",
    startedAt: "2026-12-10T18:47:00",
    durationSec: 22,
    model: "Claude Sonnet 5.5",
    tokens: 6200,
    costInr: 2.8,
    note: "Draft in review queue",
  },
  {
    id: "run_9010",
    agent: "Qualification",
    target: "48 UK brands",
    status: "Succeeded",
    startedAt: "2026-12-10T18:30:00",
    durationSec: 312,
    model: "Claude Haiku 5.5",
    tokens: 96000,
    costInr: 7.4,
    note: "11 A-tier, 19 B-tier",
  },
  {
    id: "run_9009",
    agent: "Lead Generation",
    target: "UAE furniture and decor",
    status: "Succeeded",
    startedAt: "2026-12-10T17:58:00",
    durationSec: 188,
    model: "Data API",
    tokens: 0,
    costInr: 64,
    note: "62 new companies, 9 duplicates skipped",
  },
  {
    id: "run_9008",
    agent: "Research",
    target: "Specs of Shoreditch",
    status: "Failed",
    startedAt: "2026-12-10T17:40:00",
    durationSec: 30,
    model: "Claude Haiku 5.5",
    tokens: 2100,
    costInr: 0.1,
    note: "Site blocked our crawler (robots.txt); skipped",
  },
  {
    id: "run_9007",
    agent: "Strategist",
    target: "Configurator, India",
    status: "Succeeded",
    startedAt: "2026-12-10T16:05:00",
    durationSec: 74,
    model: "Claude Opus 5.5",
    tokens: 31000,
    costInr: 38,
    note: "Segment plan updated for jewellery",
  },
  {
    id: "run_9006",
    agent: "Outreach",
    target: "Campaign: Automation",
    status: "Succeeded",
    startedAt: "2026-12-10T15:00:00",
    durationSec: 640,
    model: "—",
    tokens: 0,
    costInr: 0,
    note: "58 emails sent across 4 mailboxes",
  },
  {
    id: "run_9005",
    agent: "Outreach",
    target: "Inbox classification",
    status: "Succeeded",
    startedAt: "2026-12-10T14:30:00",
    durationSec: 19,
    model: "Claude Haiku 5.5",
    tokens: 4800,
    costInr: 0.3,
    note: "8 replies classified",
  },
  {
    id: "run_9004",
    agent: "Performance",
    target: "Weekly review",
    status: "Succeeded",
    startedAt: "2026-12-08T09:00:00",
    durationSec: 96,
    model: "Claude Opus 5.5",
    tokens: 42000,
    costInr: 51,
    note: "Suggests shorter subject lines for UK",
  },
];

/* ---------- analytics ---------- */
export const weekly = [
  { week: "19 Oct", leads: 120, sent: 0, replies: 0, meetings: 0 },
  { week: "26 Oct", leads: 210, sent: 0, replies: 0, meetings: 0 },
  { week: "2 Nov", leads: 340, sent: 0, replies: 0, meetings: 0 },
  { week: "9 Nov", leads: 470, sent: 40, replies: 2, meetings: 0 },
  { week: "16 Nov", leads: 590, sent: 110, replies: 7, meetings: 1 },
  { week: "23 Nov", leads: 720, sent: 190, replies: 14, meetings: 3 },
  { week: "30 Nov", leads: 860, sent: 205, replies: 17, meetings: 3 },
  { week: "7 Dec", leads: 1012, sent: 168, replies: 15, meetings: 3 },
];

export const funnel = [
  { stage: "Discovered", count: 1012 },
  { stage: "Researched", count: 846 },
  { stage: "Qualified (A/B)", count: 512 },
  { stage: "Contacted", count: 438 },
  { stage: "Replied", count: 55 },
  { stage: "Positive", count: 22 },
  { stage: "Meetings", count: 10 },
];

export const costs = [
  { item: "Lead data credits", inr: 18400 },
  { item: "Email verification", inr: 4200 },
  { item: "LLM usage", inr: 6900 },
  { item: "Mailboxes and domains", inr: 9800 },
  { item: "Hosting and tools", inr: 14600 },
];

export const segmentPerformance = [
  {
    segment: "Furniture, India",
    offer: "configurator" as Offer,
    sent: 142,
    replyRate: 7.7,
    positive: 4,
    meetings: 2,
    costPerMeetingInr: 11800,
  },
  {
    segment: "Jewellery, UK",
    offer: "configurator" as Offer,
    sent: 96,
    replyRate: 5.2,
    positive: 3,
    meetings: 1,
    costPerMeetingInr: 21500,
  },
  {
    segment: "Home decor, India",
    offer: "configurator" as Offer,
    sent: 74,
    replyRate: 5.4,
    positive: 2,
    meetings: 1,
    costPerMeetingInr: 16200,
  },
  {
    segment: "Fashion, India",
    offer: "automation" as Offer,
    sent: 188,
    replyRate: 9.6,
    positive: 7,
    meetings: 4,
    costPerMeetingInr: 7900,
  },
  {
    segment: "Beauty, UAE",
    offer: "automation" as Offer,
    sent: 121,
    replyRate: 7.4,
    positive: 4,
    meetings: 1,
    costPerMeetingInr: 19300,
  },
  {
    segment: "Food and beverage, India",
    offer: "automation" as Offer,
    sent: 92,
    replyRate: 6.5,
    positive: 2,
    meetings: 1,
    costPerMeetingInr: 14700,
  },
];

export const services = [
  {
    id: "sv_1",
    name: "3D product configurator",
    offer: "configurator" as Offer,
    active: true,
    priority: "Lead",
    startingAtInr: 350000,
    proof: [
      "Sofa configurator demo (12 fabrics, 4 leg finishes)",
      "Ring builder with live metal and stone switch",
      "AR placement on iOS and Android",
    ],
    icp: "Variant-heavy D2C: furniture, decor, jewellery, eyewear, footwear, watches",
    rules: {
      countries: ["IN", "AE", "GB"],
      categories: ["Furniture", "Home decor", "Jewellery", "Eyewear", "Footwear", "Watches", "Kitchen"],
      platforms: ["shopify", "woocommerce", "magento"],
      minVariantsPerProduct: 4,
      minOrderValue: { IN: 5000, AE: 400, GB: 100 },
      exclude: ["Already runs a full 3D configurator"],
      targetRoles: ["Founder", "Head of e-commerce", "Head of growth"],
    } as SampleIcpRules,
  },
  {
    id: "sv_2",
    name: "3D / interactive website",
    offer: "site3d" as Offer,
    active: true,
    priority: "Lead",
    startingAtInr: 400000,
    proof: ["Watch launch page with exploded-view scroll", "Skincare site with 3D ingredient story"],
    icp: "Premium or newly funded brands planning a launch or refresh",
    rules: {
      countries: ["IN", "AE", "GB"],
      categories: ["Watches", "Jewellery", "Beauty", "Skincare", "Footwear", "Home decor"],
      requiredSignals: ["Funding news", "Product launch", "Brand refresh", "New marketing hire"],
      exclude: ["Site already has 3D or WebGL product views"],
      targetRoles: ["Founder", "Head of brand", "Head of marketing"],
    } as SampleIcpRules,
  },
  {
    id: "sv_3",
    name: "E-commerce automation",
    offer: "automation" as Offer,
    active: true,
    priority: "Lead",
    startingAtInr: 180000,
    proof: [
      "COD confirmation on WhatsApp",
      "Order and stock sync across Shopify, Amazon and Noon",
      "Abandoned cart and CRM dashboard",
    ],
    icp: "300–5,000 orders a month across two or more channels",
    rules: {
      countries: ["IN", "AE"],
      monthlyOrders: { min: 300, max: 5000 },
      needsMarketplace: true,
      requiredSignals: ["COD offered", "WhatsApp chat", "Hiring for operations or support"],
      targetRoles: ["Founder", "Head of operations", "Head of e-commerce"],
    } as SampleIcpRules,
  },
];

export const otherServices = [
  "AI-powered business automation",
  "Custom CRM and ERP",
  "Quick-commerce automation",
  "WhatsApp business automation",
  "Custom business dashboards",
  "SaaS product development",
  "E-commerce website development",
  "AI business intelligence",
  "Custom software development",
];

export const mailboxes = [
  {
    address: "priya@xyratek-studio.example",
    domain: "xyratek-studio.example",
    dailyCap: 40,
    sentToday: 31,
    warmup: "Ready",
    health: 0.04,
  },
  {
    address: "karthik@xyratek-studio.example",
    domain: "xyratek-studio.example",
    dailyCap: 40,
    sentToday: 28,
    warmup: "Ready",
    health: 0.0,
  },
  {
    address: "priya@tryxyratek.example",
    domain: "tryxyratek.example",
    dailyCap: 30,
    sentToday: 22,
    warmup: "Ready",
    health: 0.06,
  },
  {
    address: "divya@tryxyratek.example",
    domain: "tryxyratek.example",
    dailyCap: 15,
    sentToday: 9,
    warmup: "Warming, day 18 of 28",
    health: 0.0,
  },
];

export const countryRules = [
  {
    country: "India",
    law: "DPDP Act 2023, Rules 2025",
    basis: "Legitimate use for B2B; consent records kept",
    email: "Allowed with opt-out",
    whatsapp: "Opt-in only",
    status: "Active",
  },
  {
    country: "UAE",
    law: "PDPL",
    basis: "Legitimate interest documented",
    email: "Allowed with opt-out",
    whatsapp: "Opt-in only",
    status: "Active",
  },
  {
    country: "United Kingdom",
    law: "UK GDPR and PECR",
    basis: "Legitimate interest for limited companies",
    email: "Limited companies only; sole traders need consent",
    whatsapp: "Opt-in only",
    status: "Active",
  },
];
