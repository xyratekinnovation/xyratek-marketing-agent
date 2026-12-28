// The ICP rule check. Pure, so it needs no database.
import { describe, expect, it } from "vitest";
import { type CompanyFacts, matchIcp } from "../src/targeting.js";

const brand = (over: Partial<CompanyFacts> = {}): CompanyFacts => ({
  domain: "sofas.example",
  country: "IN",
  category: "Furniture",
  platform: "shopify",
  variantsPerProduct: 12,
  typicalOrderValue: 42000,
  monthlyOrdersEstimate: 900,
  marketplaces: ["Amazon"],
  ...over,
});

describe("matchIcp", () => {
  it("matches when no rule is set", () => {
    expect(matchIcp({}, brand())).toEqual({ matches: true, failed: [], unknown: [] });
  });

  it("checks country, category, platform, variants and order value", () => {
    const rules = {
      countries: ["IN" as const],
      categories: ["furniture"],
      platforms: ["shopify" as const],
      minVariantsPerProduct: 4,
      minOrderValue: { IN: 5000 },
    };
    expect(matchIcp(rules, brand()).matches).toBe(true);
    const miss = matchIcp(
      rules,
      brand({ country: "GB", category: "Snacks", variantsPerProduct: 1, platform: "custom" }),
    );
    expect(miss.matches).toBe(false);
    expect(miss.failed).toHaveLength(4);
    expect(miss.failed[0]).toBe("Country UK is not targeted");
  });

  it("matches categories either way round, ignoring case", () => {
    expect(matchIcp({ categories: ["Jewellery"] }, brand({ category: "Fine jewellery" })).matches).toBe(true);
    expect(matchIcp({ categories: ["Home decor and lighting"] }, brand({ category: "home decor" })).matches).toBe(true);
  });

  it("uses each country's own currency for order value", () => {
    const rules = { minOrderValue: { IN: 5000, GB: 100 } };
    expect(matchIcp(rules, brand({ country: "GB", typicalOrderValue: 120 })).matches).toBe(true);
    expect(matchIcp(rules, brand({ country: "IN", typicalOrderValue: 1200 })).failed).toEqual([
      "Order value ₹1,200 is under ₹5,000",
    ]);
    // No UAE threshold set: no rule for UAE brands.
    expect(matchIcp(rules, brand({ country: "AE", typicalOrderValue: 1 })).matches).toBe(true);
  });

  it("does not hold unknown facts against a brand, but lists them", () => {
    const m = matchIcp(
      { categories: ["Furniture"], minVariantsPerProduct: 4, monthlyOrders: { min: 300 }, platforms: ["shopify"] },
      brand({ category: null, variantsPerProduct: null, monthlyOrdersEstimate: null, platform: "unknown" }),
    );
    expect(m).toEqual({
      matches: true,
      failed: [],
      unknown: ["Category", "Store platform", "Variants per product", "Monthly orders"],
    });
  });

  it("checks the order range, marketplaces and excluded domains", () => {
    const rules = { monthlyOrders: { min: 300, max: 5000 }, needsMarketplace: true, excludeDomains: ["SOFAS.example"] };
    const m = matchIcp(rules, brand({ monthlyOrdersEstimate: 9000, marketplaces: [] }));
    expect(m.failed).toEqual([
      "Domain is on the exclusion list",
      "About 9000 orders a month, more than 5000",
      "Not on any marketplace",
    ]);
  });
});
