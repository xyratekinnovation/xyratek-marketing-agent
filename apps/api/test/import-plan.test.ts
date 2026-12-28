// The CSV reader and import planner. Pure, so no database is needed.
import { describe, expect, it } from "vitest";
import { parseCsv } from "../src/imports/csv.js";
import { type Existing, normaliseDomain, planImport, suggestMapping } from "../src/imports/plan.js";

const none: Existing = {
  domains: new Set(),
  emails: new Set(),
  suppressedDomains: new Set(),
  suppressedEmails: new Set(),
};
const opts = { defaultCountry: null, ukCorporate: false };

describe("parseCsv", () => {
  it("reads quotes, escaped quotes, line breaks in cells, CRLF and a byte-order mark", () => {
    const t = parseCsv('\uFEFFBrand,Notes\r\n"Oak, Weave","Said ""hi""\nthen left"\r\n\r\nGleam,ok\r\n');
    expect(t.headers).toEqual(["Brand", "Notes"]);
    expect(t.rows).toEqual([
      ["Oak, Weave", 'Said "hi"\nthen left'],
      ["Gleam", "ok"],
    ]);
  });

  it("detects semicolon and tab separators", () => {
    expect(parseCsv("a;b\n1;2").rows).toEqual([["1", "2"]]);
    expect(parseCsv("a\tb\n1\t2").delimiter).toBe("\t");
  });
});

describe("suggestMapping", () => {
  it("matches common header names, each column once", () => {
    const m = suggestMapping([
      "Company Name",
      "Website URL",
      "Country",
      "Full Name",
      "Job Title",
      "Work Email",
      "Industry",
    ]);
    expect(m).toMatchObject({
      name: 0,
      website: 1,
      country: 2,
      contactName: 3,
      contactTitle: 4,
      contactEmail: 5,
      category: 6,
      city: null,
    });
  });
});

describe("normaliseDomain", () => {
  it.each([
    ["https://www.Brand.example/shop?x=1", "brand.example"],
    ["brand.co.uk", "brand.co.uk"],
    ["http://shop.brand.in:8080/", "shop.brand.in"],
    ["not a site", null],
    ["", null],
  ])("%s → %s", (input, out) => expect(normaliseDomain(input)).toBe(out));
});

describe("planImport", () => {
  const table = parseCsv(
    [
      "Brand,Website,Country,Contact,Title,Email",
      "Oak & Weave,https://oakweave.example,India,Asha Rao,Founder,asha@oakweave.example",
      "Oak & Weave,oakweave.example,IN,Ravi K,Head of growth,ravi@oakweave.example",
      "Gleam Rings,gleam.example,United Kingdom,Sam Lee,Founder,sam@gleam.example",
      "Solo Maker,solomaker.example,UK,Jo Bloggs,Owner,jo.bloggs@gmail.com",
      "No Site,,India,,,",
      "Bad Site,not a site,India,,,",
      "Far Away,faraway.example,USA,,,",
      "Known,known.example,UAE,,,",
      "Blocked,blocked.example,UAE,,,",
      "Dup Person,dupperson.example,India,Asha Again,,ASHA@oakweave.example",
      "Generic,generic.example,Dubai,,,info@generic.example",
    ].join("\n"),
  );
  const mapping = suggestMapping(table.headers);
  const existing: Existing = {
    ...none,
    domains: new Set(["known.example"]),
    suppressedDomains: new Set(["blocked.example"]),
  };

  it("plans new, existing, merged and skipped rows with reasons", () => {
    const plan = planImport(table, mapping, opts, existing);
    expect(plan.rows.map((r) => [r.row, r.status])).toEqual([
      [1, "new"],
      [2, "merged"],
      [3, "new"],
      [4, "new"],
      [5, "skipped"],
      [6, "skipped"],
      [7, "skipped"],
      [8, "existing"],
      [9, "skipped"],
      [10, "new"],
      [11, "new"],
    ]);
    const reasons = plan.rows.filter((r) => r.status === "skipped").map((r) => ("reason" in r ? r.reason : ""));
    expect(reasons).toEqual([
      "No website: the website is how brands are matched",
      "“not a site” is not a website",
      "Country “USA” is not India, the UAE or the UK",
      "On the do-not-contact list",
    ]);
    expect(plan.summary).toEqual({
      rows: 11,
      newBrands: 5,
      existingBrands: 1,
      skipped: 4,
      newContacts: 5,
      blockedContacts: 2,
    });
  });

  it("merges a brand's contacts and skips an email already used in the file", () => {
    const plan = planImport(table, mapping, opts, existing);
    expect(plan.companies.find((c) => c.domain === "oakweave.example")!.contacts.map((c) => c.email)).toEqual([
      "asha@oakweave.example",
      "ravi@oakweave.example",
    ]);
    expect(plan.rows[9]).toMatchObject({ note: "Contact already in the system" });
  });

  it("blocks UK contacts unless confirmed corporate, and always blocks UK webmail", () => {
    const blocked = planImport(table, mapping, opts, existing);
    const basis = (p: typeof blocked, d: string) => p.companies.find((c) => c.domain === d)!.contacts[0]!.lawfulBasis;
    expect(basis(blocked, "gleam.example")).toBe("blocked_consent_required");
    expect(basis(blocked, "oakweave.example")).toBe("legitimate_interest");
    const corporate = planImport(table, mapping, { ...opts, ukCorporate: true }, existing);
    expect(basis(corporate, "gleam.example")).toBe("legitimate_interest");
    expect(basis(corporate, "solomaker.example")).toBe("blocked_consent_required");
  });

  it("flags generic inboxes and uses the default country", () => {
    const plan = planImport(table, mapping, opts, existing);
    expect(plan.companies.find((c) => c.domain === "generic.example")!.contacts[0]!.warnings).toContain(
      "Generic inbox, not a person",
    );
    const noCountry = parseCsv("Brand,Website\nX,x.example");
    expect(planImport(noCountry, suggestMapping(noCountry.headers), opts, none).rows[0]).toMatchObject({
      status: "skipped",
    });
    expect(
      planImport(noCountry, suggestMapping(noCountry.headers), { ...opts, defaultCountry: "IN" }, none).rows[0],
    ).toMatchObject({
      status: "new",
      country: "IN",
    });
  });
});
