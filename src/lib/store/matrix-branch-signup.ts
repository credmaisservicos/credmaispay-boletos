import "server-only";

import { z } from "zod";
import { PIX_KEY_TYPES } from "./registration";

const payout = z.object({ matrix_name: z.string(), pix_mask: z.string().regex(/^••••.{0,4}$/u).nullable(),
  pix_type: z.enum(["CPF", "CNPJ", "EMAIL", "PHONE", "RANDOM"]).nullable() });

export function readMatrixBranchPayout(value: unknown) {
  const result = payout.safeParse(value);
  if (!result.success) return null;
  const { matrix_name: name, pix_mask: mask, pix_type: kind } = result.data;
  return { name, pixLabel: mask && kind ? `${PIX_KEY_TYPES[kind]} · ${mask}` : null };
}
