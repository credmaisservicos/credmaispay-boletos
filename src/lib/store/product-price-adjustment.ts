export const MAX_PRODUCT_CENTS = 99_999_999_999;
export const MAX_BULK_PRICE_ITEMS = 50;

export function parsePriceAdjustment(value: string) {
  const match = /^([+-]?)(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const [, sign, integer, decimals = ""] = match;
  const bps = (sign === "-" ? -1 : 1) * (Number(integer) * 100 + Number(decimals.padEnd(2, "0")));
  return bps > -10_000 && bps <= 2_147_483_647 && bps !== 0 ? bps : null;
}

export function adjustedProductPrice(cents: number, bps: number) {
  const scaled = BigInt(cents) * (BigInt(10_000) + BigInt(bps));
  return Number((scaled + BigInt(5_000)) / BigInt(10_000));
}

export type PriceAdjustmentProduct = { id: string; name: string; price_cents: number; entry_cents: number; locked: boolean };
