import { z } from "zod";

export const REPURCHASE_CONSENT_VERSION = 1;
export const REPURCHASE_CONSENT_ANCHOR = "convites-da-loja";

export const customerRepurchaseConsentSchema = z.array(z.object({
  store_id: z.uuid(), store_label: z.string(), available: z.boolean(), allowed: z.boolean(), revision: z.number().int().nonnegative(),
}));
