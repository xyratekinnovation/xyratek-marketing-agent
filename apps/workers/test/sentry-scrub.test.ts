// The scrubbing every app applies to Sentry reports (packages/config/sentry.js).
import { scrubEvent } from "@xyratek/config/sentry";
import { describe, expect, it } from "vitest";

describe("scrubEvent", () => {
  it("removes personal data and secrets before a report leaves", () => {
    const event = scrubEvent({
      message: "Could not send to priya.sharma@example.com",
      user: { id: "u_1", email: "priya.sharma@example.com", ip_address: "203.0.113.9" },
      request: {
        url: "https://staging.example.in/leads",
        query_string: "email=priya.sharma@example.com",
        cookies: { session: "abc" },
        data: { name: "Priya" },
        headers: { Authorization: "Bearer secret", Cookie: "a=b", "x-api-key": "k", "user-agent": "Chrome" },
      },
      exception: { values: [{ type: "Error", value: "Bounce from +91 98765 43210 for a@b.co" }] },
      breadcrumbs: [{ message: "fetch to x@y.com", data: { url: "https://x?token=1" } }],
    });

    expect(event.message).toBe("Could not send to [email]");
    expect(event.user).toEqual({ id: "u_1" });
    expect(event.request).toEqual({
      url: "https://staging.example.in/leads",
      query_string: "[removed]",
      headers: { "user-agent": "Chrome" },
    });
    expect(event.exception.values[0]!.value).toBe("Bounce from [phone] for [email]");
    expect(event.breadcrumbs[0]).toEqual({ message: "fetch to [email]" });
  });

  it("drops a user with no id entirely", () => {
    expect(scrubEvent({ user: { email: "a@b.co" } }).user).toBeUndefined();
  });
});
