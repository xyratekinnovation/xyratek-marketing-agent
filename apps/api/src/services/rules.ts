// Request shapes for services and ICPs. Rules are checked strictly so a typo ("minOrderValu")
// is refused instead of being saved as a rule that silently does nothing.
import { z } from "@xyratek/config/env";
import type { IcpRules } from "@xyratek/db";

export const OFFERS = ["configurator", "site3d", "automation"] as const;

const text = (max: number) => z.string().trim().min(1).max(max);
const list = (max: number, itemMax = 120) =>
  z
    .array(text(itemMax))
    .max(max)
    .transform((xs) => [...new Set(xs)]);
const amount = z.number().int().min(0).max(100_000_000);

export const rulesSchema = z
  .strictObject({
    countries: z.array(z.enum(["IN", "AE", "GB"])).max(3),
    categories: list(40),
    platforms: z.array(z.enum(["shopify", "woocommerce", "magento", "custom", "unknown"])).max(5),
    minVariantsPerProduct: z.number().int().min(1).max(1000),
    minOrderValue: z.strictObject({ IN: amount, AE: amount, GB: amount }).partial(),
    monthlyOrders: z
      .strictObject({ min: amount, max: amount })
      .partial()
      .refine((r) => r.min == null || r.max == null || r.min <= r.max, "min must not be more than max"),
    needsMarketplace: z.boolean(),
    requiredSignals: list(20),
    exclude: list(20, 200),
    excludeDomains: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .transform((d) =>
            d
              .replace(/^https?:\/\//, "")
              .replace(/^www\./, "")
              .replace(/\/.*$/, ""),
          )
          .pipe(z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, "must be a domain such as brand.example")),
      )
      .max(500),
    targetRoles: list(10, 80),
    notes: z.string().trim().max(2000),
  })
  .partial()
  // An empty list means "no rule"; drop it so the stored rules stay tidy.
  .transform((r) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) {
      if (v === undefined || (Array.isArray(v) && v.length === 0) || v === "") continue;
      if (typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0) continue;
      out[k] = v;
    }
    return out as IcpRules;
  });

const service = {
  name: text(120),
  offer: z.enum(OFFERS).nullable(),
  pitch: z.string().trim().max(2000),
  proofPoints: list(20, 300),
  startingPriceInr: amount.nullable(),
  isLeadOffer: z.boolean(),
  active: z.boolean(),
};

export const serviceBodySchema = z.strictObject(service).partial().required({ name: true });
export const servicePatchSchema = z
  .strictObject(service)
  .partial()
  .refine((p) => Object.keys(p).length > 0, "nothing to change");

export const icpBodySchema = z.strictObject({
  name: text(120),
  rules: rulesSchema.default({}),
  active: z.boolean().default(true),
});
export const icpPatchSchema = z
  .strictObject({ name: text(120), rules: rulesSchema, active: z.boolean() })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "nothing to change");

export const previewSchema = z.strictObject({ rules: rulesSchema });
