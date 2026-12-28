// The store crawler: detection, robots.txt, the private-address guard, a whole crawl against a fake store,
// and the real fetcher against a local server. No outside network needed.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crawlSite } from "../src/crawler/crawl.js";
import { readPage, readShopifyProducts, readWooProducts } from "../src/crawler/detect.js";
import { createFetcher, type Fetcher, type FetchResult, isPrivateAddress, USER_AGENT } from "../src/crawler/fetch.js";
import { parseRobots } from "../src/crawler/robots.js";
import { signalsFrom } from "../src/jobs/crawl-company.js";

const SHOPIFY_HOME = `<html><head><link href="//cdn.shopify.com/s/files/theme.css">
<script>Shopify.theme = {"name":"Dawn"}; Shopify.currency = {"active":"INR","rate":"1.0"};</script></head>
<body><a href="/products/linen-sofa">Sofa</a> <a href="https://www.amazon.in/stores/oak">Amazon</a>
<a href="https://wa.me/919999999999">Chat</a><p>Cash on delivery available across India</p></body></html>`;

describe("readPage", () => {
  it("spots Shopify, currency, marketplaces, WhatsApp, COD and a product link", () => {
    const f = readPage(SHOPIFY_HOME, "https://oak.example/");
    expect(f).toEqual({
      platform: "shopify",
      currency: "INR",
      marketplaces: ["Amazon"],
      hasWhatsapp: true,
      offersCod: true,
      hasArViewer: false,
      productUrl: "https://oak.example/products/linen-sofa",
    });
  });

  it("spots WooCommerce, Magento and 3D viewers, and ignores words inside scripts", () => {
    expect(
      readPage('<link href="/wp-content/plugins/woocommerce/x.css">' + "x".repeat(600), "https://a.example/").platform,
    ).toBe("woocommerce");
    expect(
      readPage('<script type="text/x-magento-init">{"Magento_Ui/js":1}</script>', "https://a.example/").platform,
    ).toBe("magento");
    expect(readPage("<model-viewer src='sofa.glb' ar></model-viewer>", "https://a.example/").hasArViewer).toBe(true);
    expect(readPage("<script>var t='cash on delivery'</script>", "https://a.example/").offersCod).toBe(false);
  });

  it("ignores product links to other sites", () => {
    expect(readPage('<a href="https://other.example/products/x">x</a>', "https://a.example/").productUrl).toBeNull();
  });
});

describe("catalogue readers", () => {
  it("summarises Shopify products: count, variants and median price", () => {
    const page = {
      products: [
        { variants: [{ price: "4999.00" }, {}, {}, {}] },
        { variants: [{ price: "8999.00" }, {}] },
        { variants: [{ price: "1999" }] },
      ],
    };
    expect(readShopifyProducts([page], 250)).toEqual({
      products: 3,
      more: false,
      variantsPerProduct: 2,
      medianPrice: 4999,
    });
  });

  it("summarises WooCommerce products with minor units", () => {
    const page = [
      { prices: { price: "250000", currency_code: "INR", currency_minor_unit: 2 }, variations: [1, 2, 3] },
      { prices: { price: "120000", currency_code: "INR", currency_minor_unit: 2 }, variations: [] },
    ];
    expect(readWooProducts([page], 100)).toEqual({
      products: 2,
      more: false,
      variantsPerProduct: 2,
      medianPrice: 1850,
      currency: "INR",
    });
  });
});

describe("parseRobots", () => {
  it("uses the * group, longest match, Allow on a tie, and wildcards", () => {
    const r = parseRobots(
      "User-agent: *\nDisallow: /checkout\nDisallow: /*.json$\nAllow: /products.json$\n\nUser-agent: Googlebot\nDisallow: /",
    );
    expect(r.allowed("/")).toBe(true);
    expect(r.allowed("/checkout/step")).toBe(false);
    expect(r.allowed("/feed.json")).toBe(false);
    expect(r.allowed("/products.json")).toBe(true);
  });

  it("prefers a group for our bot", () => {
    expect(parseRobots("User-agent: *\nAllow: /\n\nUser-agent: XyratekBot\nDisallow: /").allowed("/")).toBe(false);
    expect(parseRobots("User-agent: *\nDisallow:").allowed("/anything")).toBe(true);
  });
});

describe("isPrivateAddress", () => {
  it.each([
    ["127.0.0.1", true],
    ["10.1.2.3", true],
    ["172.20.0.1", true],
    ["192.168.1.1", true],
    ["169.254.169.254", true],
    ["100.64.0.1", true],
    ["0.0.0.0", true],
    ["::1", true],
    ["fd00::1", true],
    ["fe80::1", true],
    ["::ffff:10.0.0.1", true],
    ["8.8.8.8", false],
    ["172.32.0.1", false],
    ["2606:4700::1111", false],
  ])("%s → %s", (ip, expected) => expect(isPrivateAddress(ip)).toBe(expected));
});

/** A fake site: path → [status, content type, body]. */
function fakeFetcher(site: Record<string, [number, string, string]>, seen: string[] = []): Fetcher {
  return {
    async get(url) {
      const u = new URL(url);
      seen.push(u.pathname + u.search);
      const hit = site[u.pathname + u.search] ?? site[u.pathname] ?? [404, "text/html", "not found"];
      return {
        url: u.toString(),
        status: hit[0],
        contentType: hit[1],
        body: hit[2],
        headers: {},
      } satisfies FetchResult;
    },
  };
}

describe("crawlSite", () => {
  it("reads home, a product page and the product feed, then summarises", async () => {
    const seen: string[] = [];
    const products = {
      products: [
        { variants: [{ price: "45000" }, {}, {}, {}, {}, {}] },
        { variants: [{ price: "52000" }, {}, {}, {}] },
      ],
    };
    const f = await crawlSite(
      "oak.example",
      fakeFetcher(
        {
          "/robots.txt": [200, "text/plain", "User-agent: *\nDisallow: /cart"],
          "/": [200, "text/html", SHOPIFY_HOME],
          "/products/linen-sofa": [200, "text/html", "<html>product</html>"],
          "/products.json?limit=250&page=1": [200, "application/json", JSON.stringify(products)],
        },
        seen,
      ),
      0,
    );
    expect(seen).toEqual(["/robots.txt", "/", "/products/linen-sofa", "/products.json?limit=250&page=1"]);
    expect(f).toMatchObject({
      status: "ok",
      platform: "shopify",
      currency: "INR",
      catalogue: {
        products: 2,
        variantsPerProduct: 5,
        medianPrice: 48500,
        source: "https://oak.example/products.json",
      },
    });
    const signals = signalsFrom(f).map((s) => s.label);
    expect(signals).toEqual([
      "Runs on Shopify",
      "2 products, about 5 variants each",
      "No 3D or AR viewer found",
      "Sells on Amazon",
      "WhatsApp chat button",
      "Offers cash on delivery",
    ]);
  });

  it("leaves a site alone when robots.txt says so", async () => {
    const seen: string[] = [];
    const f = await crawlSite(
      "shy.example",
      fakeFetcher({ "/robots.txt": [200, "text/plain", "User-agent: *\nDisallow: /"] }, seen),
      0,
    );
    expect(f.status).toBe("blocked_by_robots");
    expect(seen).toEqual(["/robots.txt"]);
    expect(signalsFrom(f)).toEqual([]);
  });

  it("does not read the product feed when robots.txt forbids it", async () => {
    const seen: string[] = [];
    await crawlSite(
      "oak.example",
      fakeFetcher(
        {
          "/robots.txt": [200, "text/plain", "User-agent: *\nDisallow: /products"],
          "/": [200, "text/html", SHOPIFY_HOME],
        },
        seen,
      ),
      0,
    );
    expect(seen).toEqual(["/robots.txt", "/"]);
  });

  it("reports an unreachable site", async () => {
    const down: Fetcher = {
      get: async () => {
        throw new Error("ECONNREFUSED");
      },
    };
    expect(await crawlSite("down.example", down, 0)).toMatchObject({ status: "unreachable" });
  });
});

describe("createFetcher", () => {
  let server: Server;
  let base: string;
  let lastAgent = "";
  beforeAll(async () => {
    server = createServer((req, res) => {
      lastAgent = req.headers["user-agent"] ?? "";
      if (req.url === "/hop") return res.writeHead(302, { location: "/end" }).end();
      if (req.url === "/big") return res.writeHead(200, { "content-type": "text/html" }).end("x".repeat(3_000_000));
      res.writeHead(200, { "content-type": "text/html" }).end("<html>ok</html>");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("refuses private addresses unless told it is a test", async () => {
    await expect(createFetcher().get(`${base}/`)).rejects.toThrow(/private|port/i);
    await expect(createFetcher().get("http://localhost/")).rejects.toThrow();
    await expect(createFetcher().get("file:///etc/passwd")).rejects.toThrow(/Only web addresses/);
  });

  it("identifies itself, follows redirects and caps the size", async () => {
    const f = createFetcher({ allowPrivate: true });
    const r = await f.get(`${base}/hop`);
    expect(r).toMatchObject({ status: 200, url: `${base}/end` });
    expect(lastAgent).toBe(USER_AGENT);
    expect((await f.get(`${base}/big`)).body.length).toBeLessThanOrEqual(2_000_000);
  });
});
