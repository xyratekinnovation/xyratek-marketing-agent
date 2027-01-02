// The compliance gate's rules on one email, and sending hours per country.
import { describe, expect, it } from "vitest";
import { OPT_OUT_LINE } from "../src/drafts.js";
import { inSendingHours, judge } from "../src/gate.js";

// Tuesday 2027-01-05 06:00 UTC: 11:30 in India, 10:00 in Dubai, 06:00 in London.
const TUESDAY = new Date("2027-01-05T06:00:00Z");
const row = (o: Partial<Parameters<typeof judge>[0]> = {}): Parameters<typeof judge>[0] => ({
  status: "approved",
  step: 0,
  subject: "Sofas at Oak",
  body: `Hi Priya,\n\nOak sells sofas.\n\nKishore\nXyratek Innovation, Coimbatore\n\n${OPT_OUT_LINE}`,
  sent_at: null,
  cl_status: "planned",
  campaign_id: "k",
  campaign_status: "active",
  daily_cap: 15,
  company_id: "c",
  country: "IN",
  domain: "oak.example",
  contact_id: "p",
  email: "priya@oak.example",
  email_status: "valid",
  lawful_basis: "legitimate_interest",
  suppressed_email: false,
  suppressed_domain: false,
  paused: false,
  country_confirmed: true,
  campaign_sent_24h: 0,
  workspace_sent_24h: 0,
  brand_emailed_recently: false,
  first_sent_at: null,
  steps: [
    { day: 0, channel: "email" },
    { day: 4, channel: "email" },
    { day: 9, channel: "email" },
  ],
  settled_before: 0,
  ...o,
});
const codes = (o: Partial<Parameters<typeof judge>[0]>, at = TUESDAY) => {
  const r = judge(row(o), 15, at);
  return { verdict: r.verdict, codes: r.reasons.map((x) => x.code) };
};

describe("the compliance gate", () => {
  it("passes an approved, lawful, complete email in sending hours", () => {
    expect(codes({})).toEqual({ verdict: "pass", codes: [] });
  });

  it.each([
    [{ status: "drafted" }, "not_approved"],
    [{ sent_at: new Date() }, "already_sent"],
    [{ cl_status: "removed" }, "brand_removed"],
    [{ cl_status: "finished" }, "sequence_stopped"],
    [{ contact_id: null, email: null }, "no_contact"],
    [{ email_status: "invalid" }, "email_invalid"],
    [{ email_status: "risky" }, "email_risky"],
    [{ lawful_basis: "blocked_consent_required" }, "consent_required"],
    [{ suppressed_email: true }, "suppressed_email"],
    [{ suppressed_domain: true }, "suppressed_domain"],
    [{ brand_emailed_recently: true }, "brand_recently_emailed"],
    [{ body: "Hi Priya, Xyratek here." }, "no_opt_out"],
    [{ body: `Hi Priya.\n\n${OPT_OUT_LINE}` }, "no_sender"],
    [{ subject: "Hi {first_name}" }, "placeholder_left"],
    [{ subject: "Re: your sofas" }, "misleading_subject"],
  ] as const)("blocks %j (%s)", (o, code) => {
    const r = codes(o as never);
    expect(r.verdict).toBe("block");
    expect(r.codes).toContain(code);
  });

  it("blocks UK personal mailboxes but not UK company addresses", () => {
    expect(codes({ country: "GB", email: "sam@gmail.com" }, new Date("2027-01-05T10:00:00Z")).codes).toEqual([
      "uk_personal_mailbox",
    ]);
    expect(codes({ country: "GB", email: "sam@oak.co.uk" }, new Date("2027-01-05T10:00:00Z")).verdict).toBe("pass");
  });

  it.each([
    [{ paused: true }, "paused"],
    [{ country_confirmed: false }, "country_not_confirmed"],
    [{ campaign_status: "draft" }, "campaign_not_started"],
    [{ campaign_status: "paused" }, "campaign_paused"],
    [{ campaign_sent_24h: 15 }, "campaign_daily_cap"],
    [{ workspace_sent_24h: 15 }, "daily_limit"],
  ] as const)("waits when %j (%s)", (o, code) => {
    expect(codes(o as never)).toEqual({ verdict: "wait", codes: [code] });
  });

  it("does not count daily limits against follow-ups", () => {
    expect(
      codes({
        step: 1,
        subject: "Re: Sofas at Oak",
        first_sent_at: new Date("2026-12-31T06:00:00Z"),
        settled_before: 1,
        workspace_sent_24h: 99,
        campaign_sent_24h: 99,
      }).verdict,
    ).toBe("pass");
  });

  it("sends a follow-up only when due, after the earlier emails, in the thread of the first", () => {
    const first = new Date("2027-01-02T06:00:00Z"); // day 4 is 2027-01-06
    expect(codes({ step: 1, subject: "Re: Sofas at Oak" }).codes).toContain("first_not_sent");
    expect(codes({ step: 1, subject: "Re: Sofas at Oak", first_sent_at: first, settled_before: 1 })).toEqual({
      verdict: "wait",
      codes: ["not_due"],
    });
    expect(
      codes({
        step: 2,
        subject: "Re: Sofas at Oak",
        first_sent_at: new Date("2026-12-20T06:00:00Z"),
        settled_before: 1,
      }).codes,
    ).toEqual(["earlier_not_sent"]);
    expect(
      codes({ step: 1, subject: "Re: Sofas at Oak", first_sent_at: "2026-12-31T06:00:00.000Z", settled_before: 1 })
        .verdict,
    ).toBe("pass");
  });

  it("a block outweighs a wait", () => {
    expect(codes({ paused: true, suppressed_domain: true }).verdict).toBe("block");
  });
});

describe("sending hours", () => {
  it.each([
    ["IN", "2027-01-05T06:00:00Z", true], // Tue 11:30 IST
    ["IN", "2027-01-05T13:00:00Z", false], // Tue 18:30 IST
    ["IN", "2027-01-09T06:00:00Z", true], // Sat 11:30 IST: Saturday is a working day
    ["IN", "2027-01-10T06:00:00Z", false], // Sunday
    ["AE", "2027-01-05T05:00:00Z", true], // Tue 09:00 Dubai
    ["AE", "2027-01-09T06:00:00Z", false], // Saturday
    ["GB", "2027-01-05T06:00:00Z", false], // 06:00 London
    ["GB", "2027-01-05T16:59:00Z", true], // 16:59 London
    ["GB", "2027-07-06T16:30:00Z", false], // 17:30 London in summer time
  ] as const)("%s at %s: %s", (country, at, open) => {
    expect(inSendingHours(country, new Date(at))).toBe(open);
  });
});
