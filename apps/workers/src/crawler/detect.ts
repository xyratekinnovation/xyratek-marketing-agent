// What a store's public pages say about it. Pure functions over HTML and JSON, so they are easy to test.
// The crawler keeps only these facts, never the page text (pages can hold people's names).

export type Platform = "shopify" | "woocommerce" | "magento" | "custom" | "unknown";

export interface PageFacts {
  platform: Platform;
  hasWhatsapp: boolean;
  offersCod: boolean;
  hasArViewer: boolean;
  /** Marketplace names linked from the page, e.g. "Amazon", "Flipkart". */
  marketplaces: string[];
  /** ISO currency code the page declares, if any. */
  currency: string | null;
  /** A product page linked from this page, to read next. */
  productUrl: string | null;
}

const PLATFORM_RULES: [Platform, RegExp][] = [
  ["shopify", /cdn\.shopify\.com|Shopify\.theme|\.myshopify\.com|shopify-section/i],
  ["woocommerce", /wp-content\/plugins\/woocommerce|woocommerce-|wc-block|\bwc_add_to_cart/i],
  ["magento", /Magento_|mage\/cookies|\bmage-init\b|static\/version\d+\/frontend/i],
];

const MARKETPLACES: [string, RegExp][] = [
  ["Amazon", /https?:\/\/(?:www\.)?amazon\.(?:in|ae|co\.uk|com)\/(?!gp\/help)/i],
  ["Flipkart", /https?:\/\/(?:www\.)?flipkart\.com\//i],
  ["Myntra", /https?:\/\/(?:www\.)?myntra\.com\//i],
  ["Nykaa", /https?:\/\/(?:www\.)?nykaa(?:fashion)?\.com\//i],
  ["Ajio", /https?:\/\/(?:www\.)?ajio\.com\//i],
  ["Meesho", /https?:\/\/(?:www\.)?meesho\.com\//i],
  ["Tata CLiQ", /https?:\/\/(?:www\.)?tatacliq\.com\//i],
  ["Noon", /https?:\/\/(?:www\.)?noon\.com\//i],
  ["Namshi", /https?:\/\/(?:www\.)?namshi\.com\//i],
  ["Etsy", /https?:\/\/(?:www\.)?etsy\.com\/(?:shop|listing)/i],
  ["Not on the High Street", /https?:\/\/(?:www\.)?notonthehighstreet\.com\//i],
];

const AR_3D =
  /<model-viewer|sketchfab\.com\/models|threekit|vectary\.com|zakeke|8thwall|"ar_enabled"|shopify[_-]?(?:ar|3d|model)|data-shopify-xr|xr-button|webar/i;

/** Visible words only: scripts, styles and tags removed, so a word in code does not count. */
export function visibleText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function readPage(html: string, pageUrl: string, headers: Record<string, string> = {}): PageFacts {
  const head = Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
  const platform =
    PLATFORM_RULES.find(([, re]) => re.test(html) || re.test(head))?.[0] ??
    (/x-shopid|x-shopify/i.test(head)
      ? "shopify"
      : /x-magento/i.test(head)
        ? "magento"
        : html.length > 500
          ? "custom"
          : "unknown");
  const text = visibleText(html);
  const currency =
    html.match(/Shopify\.currency\s*=\s*\{[^}]*"active"\s*:\s*"([A-Z]{3})"/)?.[1] ??
    html.match(/property=["'](?:og|product):price:currency["']\s+content=["']([A-Z]{3})["']/i)?.[1]?.toUpperCase() ??
    html.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/)?.[1] ??
    null;

  return {
    platform,
    hasWhatsapp: /(?:wa\.me\/|api\.whatsapp\.com\/send|web\.whatsapp\.com\/send|whatsapp:\/\/send)/i.test(html),
    offersCod: /\bcash on delivery\b|\bCOD (?:available|option|orders?)\b|\bpay on delivery\b/i.test(text),
    hasArViewer: AR_3D.test(html),
    marketplaces: MARKETPLACES.filter(([, re]) => re.test(html)).map(([name]) => name),
    currency,
    productUrl: findProductUrl(html, pageUrl),
  };
}

function findProductUrl(html: string, pageUrl: string): string | null {
  const base = new URL(pageUrl);
  for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    const href = m[1]!;
    if (!/\/products?\/[^/?]+/i.test(href)) continue;
    try {
      const u = new URL(href, base);
      if (u.hostname.replace(/^www\./, "") === base.hostname.replace(/^www\./, "")) return u.toString();
    } catch {
      // not a usable link
    }
  }
  return null;
}

export interface CatalogueFacts {
  /** Products seen; capped by the pages read, so "at least". */
  products: number;
  /** True when there were more than the pages read show. */
  more: boolean;
  /** Average variants per product, rounded. */
  variantsPerProduct: number | null;
  /** Median price of a product's first variant, whole currency units. */
  medianPrice: number | null;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2);
};

/** Shopify's public /products.json: products with variants and prices as strings in major units. */
export function readShopifyProducts(pages: unknown[], pageSize: number): CatalogueFacts {
  const products = pages.flatMap(
    (p) => ((p as { products?: unknown[] })?.products ?? []) as { variants?: { price?: string }[] }[],
  );
  const variantCounts = products.map((p) => p.variants?.length ?? 0).filter((n) => n > 0);
  const prices = products.map((p) => Number(p.variants?.[0]?.price)).filter((n) => Number.isFinite(n) && n > 0);
  const last = (pages.at(-1) as { products?: unknown[] })?.products ?? [];
  return {
    products: products.length,
    more: last.length >= pageSize,
    variantsPerProduct: variantCounts.length
      ? Math.round(variantCounts.reduce((a, b) => a + b, 0) / variantCounts.length)
      : null,
    medianPrice: median(prices),
  };
}

/** WooCommerce's public Store API: prices in minor units with the currency's decimal places. */
export function readWooProducts(pages: unknown[], pageSize: number): CatalogueFacts & { currency: string | null } {
  type P = {
    variations?: unknown[];
    prices?: { price?: string; currency_code?: string; currency_minor_unit?: number };
  };
  const products = pages.flatMap((p) => (Array.isArray(p) ? (p as P[]) : []));
  const prices = products
    .map((p) => Number(p.prices?.price) / 10 ** (p.prices?.currency_minor_unit ?? 2))
    .filter((n) => Number.isFinite(n) && n > 0);
  const variantCounts = products.map((p) => p.variations?.length || 1);
  const last = pages.at(-1);
  return {
    products: products.length,
    more: Array.isArray(last) && last.length >= pageSize,
    variantsPerProduct: variantCounts.length
      ? Math.round(variantCounts.reduce((a, b) => a + b, 0) / variantCounts.length)
      : null,
    medianPrice: median(prices),
    currency: products.find((p) => p.prices?.currency_code)?.prices?.currency_code ?? null,
  };
}
