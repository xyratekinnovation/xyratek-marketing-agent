// One crawl of one brand's website: robots.txt, the home page, one product page, and the store's public
// product feed when it has one. At most 6 requests, one at a time, with a pause between them.
import { type Fetcher, FetchRefused } from "./fetch.js";
import { parseRobots } from "./robots.js";
import { type CatalogueFacts, type Platform, readPage, readShopifyProducts, readWooProducts } from "./detect.js";

export interface CrawlFindings {
  status: "ok" | "blocked_by_robots" | "unreachable" | "error";
  /** One plain sentence for people. */
  note: string;
  homeUrl: string | null;
  platform: Platform;
  hasWhatsapp: boolean | null;
  offersCod: boolean | null;
  hasArViewer: boolean | null;
  marketplaces: string[];
  currency: string | null;
  catalogue: (CatalogueFacts & { source: string }) | null;
}

const PAGE = 250;
const WOO_PAGE = 100;
const MAX_FEED_PAGES = 2;

const empty = (status: CrawlFindings["status"], note: string, homeUrl: string | null = null): CrawlFindings => ({
  status,
  note,
  homeUrl,
  platform: "unknown",
  hasWhatsapp: null,
  offersCod: null,
  hasArViewer: null,
  marketplaces: [],
  currency: null,
  catalogue: null,
});

export async function crawlSite(domain: string, fetcher: Fetcher, pauseMs = 1000): Promise<CrawlFindings> {
  const pause = () => new Promise((r) => setTimeout(r, pauseMs));
  let origin = `https://${domain}`;

  // robots.txt first; a missing or unreadable file means no rules.
  let robots = parseRobots("");
  try {
    const r = await fetcher.get(`${origin}/robots.txt`, "text");
    origin = new URL(r.url).origin;
    if (r.status === 200 && !/html/i.test(r.contentType)) robots = parseRobots(r.body);
  } catch (err) {
    if (err instanceof FetchRefused) return empty("unreachable", `Not read: ${err.message}.`);
    try {
      // Some small sites only answer on plain http.
      const r = await fetcher.get(`http://${domain}/robots.txt`, "text");
      origin = new URL(r.url).origin;
      if (r.status === 200 && !/html/i.test(r.contentType)) robots = parseRobots(r.body);
    } catch {
      return empty("unreachable", "The website did not answer.");
    }
  }
  if (!robots.allowed("/"))
    return empty("blocked_by_robots", "The website asks bots not to read it, so it was left alone.");

  await pause();
  let home;
  try {
    home = await fetcher.get(`${origin}/`, "html");
  } catch (err) {
    return empty(
      "unreachable",
      err instanceof FetchRefused ? `Not read: ${err.message}.` : "The website did not answer.",
    );
  }
  if (home.status >= 400)
    return empty("unreachable", `The home page answered with an error (${home.status}).`, home.url);
  if (!/html/i.test(home.contentType)) return empty("error", "The home page is not a web page.", home.url);

  const facts = readPage(home.body, home.url, home.headers);
  const findings: CrawlFindings = {
    status: "ok",
    note: "",
    homeUrl: home.url,
    platform: facts.platform,
    hasWhatsapp: facts.hasWhatsapp,
    offersCod: facts.offersCod,
    hasArViewer: facts.hasArViewer,
    marketplaces: facts.marketplaces,
    currency: facts.currency,
    catalogue: null,
  };

  // One product page: 3D viewers, COD and WhatsApp buttons often appear only there.
  if (facts.productUrl && robots.allowed(new URL(facts.productUrl).pathname)) {
    await pause();
    try {
      const p = await fetcher.get(facts.productUrl, "html");
      if (p.status < 400 && /html/i.test(p.contentType)) {
        const pf = readPage(p.body, p.url, p.headers);
        findings.hasArViewer ||= pf.hasArViewer;
        findings.offersCod ||= pf.offersCod;
        findings.hasWhatsapp ||= pf.hasWhatsapp;
        findings.marketplaces = [...new Set([...findings.marketplaces, ...pf.marketplaces])];
        findings.currency ??= pf.currency;
        if (findings.platform === "custom" && pf.platform !== "custom") findings.platform = pf.platform;
      }
    } catch {
      // The home page was enough.
    }
  }

  // The public product feed, for catalogue size, variants and prices.
  if (findings.platform === "shopify" && robots.allowed("/products.json")) {
    const pages: unknown[] = [];
    for (let page = 1; page <= MAX_FEED_PAGES; page++) {
      await pause();
      try {
        const r = await fetcher.get(`${origin}/products.json?limit=${PAGE}&page=${page}`, "json");
        if (r.status !== 200) break;
        const json = JSON.parse(r.body) as { products?: unknown[] };
        pages.push(json);
        if ((json.products?.length ?? 0) < PAGE) break;
      } catch {
        break;
      }
    }
    if (pages.length) findings.catalogue = { ...readShopifyProducts(pages, PAGE), source: `${origin}/products.json` };
  } else if (findings.platform === "woocommerce" && robots.allowed("/wp-json/wc/store/v1/products")) {
    const pages: unknown[] = [];
    for (let page = 1; page <= MAX_FEED_PAGES; page++) {
      await pause();
      try {
        const r = await fetcher.get(`${origin}/wp-json/wc/store/v1/products?per_page=${WOO_PAGE}&page=${page}`, "json");
        if (r.status !== 200) break;
        const json = JSON.parse(r.body) as unknown[];
        pages.push(json);
        if (!Array.isArray(json) || json.length < WOO_PAGE) break;
      } catch {
        break;
      }
    }
    if (pages.length) {
      const woo = readWooProducts(pages, WOO_PAGE);
      findings.currency ??= woo.currency;
      findings.catalogue = { ...woo, source: `${origin}/wp-json/wc/store/v1/products` };
    }
  }

  const bits = [
    findings.platform === "custom"
      ? "a custom-built site"
      : findings.platform === "unknown"
        ? "an unknown platform"
        : findings.platform,
    findings.catalogue ? `${findings.catalogue.products}${findings.catalogue.more ? "+" : ""} products read` : null,
  ].filter(Boolean);
  findings.note = `Read the home page${facts.productUrl ? " and a product page" : ""}: ${bits.join(", ")}.`;
  return findings;
}
