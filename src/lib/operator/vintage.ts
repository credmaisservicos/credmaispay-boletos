import "server-only";
import { z } from "zod";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { STORE_SEGMENTS } from "@/lib/store/registration";

const count = z.preprocess(value => typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value, z.int().nonnegative());
const row = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/), sales: count,
  financed_cents: count, late30_cents: count, late60_cents: count, late90_cents: count, paid_cents: count,
  first_observed: count, first_late: count, first_unverified: count, second_observed: count, second_late: count, second_unverified: count,
});
const rows = z.array(row);

export function readVintageFilter(params: { loja?: unknown; segmento?: unknown; vendedor?: unknown }) {
  const store = params.loja ? parseUnitId(params.loja) : null;
  const seller = params.vendedor ? parseUnitId(params.vendedor) : null;
  const segment = typeof params.segmento === "string" && Object.hasOwn(STORE_SEGMENTS, params.segmento) ? params.segmento : null;
  return { store, seller, segment,
    valid: (!params.loja || Boolean(store)) && (!params.vendedor || Boolean(seller)) && (!params.segmento || Boolean(segment)) };
}

export function readVintageRows(data: unknown) {
  const result = rows.safeParse(data);
  if (!result.success || result.data.some(row => row.first_late > row.first_observed || row.second_late > row.second_observed)) return null;
  return result.data;
}

export const vintageDefaultRate = (late: number, base: number) => base > 0 ? (late / base).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 }) : null;
