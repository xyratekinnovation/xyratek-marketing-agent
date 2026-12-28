// The public pages the research agent reads: the home page, an "about" page and a product page, as plain
// text with email addresses and phone numbers removed. Same manners as the crawler (robots.txt, limits).
import { visibleText } from "../crawler/detect.js";
import type { Fetcher } from "../crawler/fetch.js";
import { parseRobots } from "../crawler/robots.js";

export interface Page {
  url: string;
  text: string;
}

const MAX_CHARS = 5000;

/** Removes email addresses and phone numbers, so they never reach a model. */
export function redact(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email removed]")
    .replace(/(?:\+|00)?\d[\d\s().-]{8,}\d/g, (m) => (m.replace(/\D/g, "").length >= 9 ? "[phone removed]" : m));
}

function links(html: string, base: URL, pattern: RegExp): string | null {
  for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    try {
      const u = new URL(m[1]!, base);
      if (u.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) continue;
      if (pattern.test(u.pathname)) return u.toString();
    } catch {
      // not a usable link
    }
  }
  return null;
}

export async function readPages(domain: string, fetcher: Fetcher, pauseMs = 1000): Promise<Page[]> {
  const pause = () => new Promise((r) => setTimeout(r, pauseMs));
  let origin = `https://${domain}`;
  let robots = parseRobots("");
  try {
    const r = await fetcher.get(`${origin}/robots.txt`, "text");
    origin = new URL(r.url).origin;
    if (r.status === 200 && !/html/i.test(r.contentType)) robots = parseRobots(r.body);
  } catch {
    return [];
  }
  if (!robots.allowed("/")) return [];

  const pages: Page[] = [];
  await pause();
  let homeHtml: string;
  try {
    const home = await fetcher.get(`${origin}/`, "html");
    if (home.status >= 400 || !/html/i.test(home.contentType)) return [];
    homeHtml = home.body;
    pages.push({ url: home.url, text: redact(visibleText(home.body)).slice(0, MAX_CHARS) });
  } catch {
    return [];
  }

  const base = new URL(pages[0]!.url);
  const more = [
    links(homeHtml, base, /\/(?:pages\/)?(?:about|about-us|our-story|story|who-we-are)\/?$/i),
    links(homeHtml, base, /\/products?\/[^/]+\/?$/i),
  ].filter((u): u is string => Boolean(u) && robots.allowed(new URL(u!).pathname));
  for (const url of [...new Set(more)]) {
    await pause();
    try {
      const p = await fetcher.get(url, "html");
      if (p.status < 400 && /html/i.test(p.contentType)) {
        pages.push({ url: p.url, text: redact(visibleText(p.body)).slice(0, MAX_CHARS) });
      }
    } catch {
      // the pages already read are enough
    }
  }
  return pages.filter((p) => p.text.length > 40);
}
