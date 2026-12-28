// The dashboard describes every model the gateway may use, so each needs a description and a price.
import { describe, expect, it } from "vitest";
import { describeRole, MODEL_INFO, MODELS } from "../src/catalog.js";
import { PRICES } from "../src/prices.js";

describe("model catalog", () => {
  const used = [...new Set(Object.values(MODELS).flatMap((choices) => choices.map((c) => c.model)))];

  it.each(used)("describes and prices %s", (model) => {
    expect(MODEL_INFO[model]?.name).toBeTruthy();
    expect(PRICES[model]).toBeDefined();
  });

  it("never marks a free, training provider as safe for personal data", () => {
    for (const choices of Object.values(MODELS)) {
      for (const c of choices) {
        if (c.provider === "gemini") expect(MODEL_INFO[c.model]!.personalDataAllowed).toBe(false);
      }
    }
  });

  it("lists a role's models first choice first", () => {
    expect(describeRole("bulk").map((m) => m.name)).toEqual(["Gemini 3.1 Flash-Lite", "Claude Haiku 5.5"]);
  });
});
