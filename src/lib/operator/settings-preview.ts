import { calculateInstallmentTerms } from "@/lib/billing/payment-terms";
import { lateChargesCents } from "@/lib/billing/late-charges";
import { parseMoneyCents } from "@/lib/ui/money";

/** Pure helpers behind the live previews of the settings screens (the same rules the saving actions use). */

/** "12,99" or "12.5" typed in a percent field to basis points; null when outside 0% to 100% with two decimals. */
export function parseBps(text: string) {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bps <= 10_000 ? bps : null;
}

export const bpsText = (bps: number) => `${(bps / 100).toFixed(2).replace(".", ",")}%`;

/** Integer field inside [min, max]; null otherwise (empty included). */
export function parseWholeNumber(text: string, min: number, max: number) {
  if (!/^\d{1,9}$/.test(text.trim())) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

/** "3, 7, 15": up to 5 distinct days from 1 to 60, ascending; null when any item is invalid. */
export function parseReminderDays(text: string) {
  const items = text.split(/[,\s;]+/).filter(Boolean);
  if (items.length > 5) return null;
  const days = items.map((item) => parseWholeNumber(item, 1, 60));
  return days.every((day) => day !== null) ? [...new Set(days as number[])].sort((a, b) => a - b) : null;
}

/** Valid installment counts worth showing for a limit: a handful from 1x up to the limit itself. */
export function installmentCounts(max: number) {
  return [...new Set([1, 2, 3, 6, 10, 12, 18, 24, 36, 48, max])].filter((count) => count >= 1 && count <= max).sort((a, b) => a - b);
}

/** One row per installment count for a R$ 1.000,00 sale without entry (same helper as the sale simulator). */
export function installmentRows(max: number, rateBps: number, saleAmountCents = 100_000) {
  return installmentCounts(max).map((count) => ({ count, ...calculateInstallmentTerms({ saleAmountCents, entryCents: 0, count, rateBps }) }));
}

/** What a R$ 100,00 installment costs after 30 days late under the typed policy. */
export function lateExample(lateFeeBps: number, lateInterestMonthlyBps: number, amountCents = 10_000) {
  const charges = lateChargesCents(amountCents, "2026-01-01", "2026-01-31", { lateFeeBps, lateInterestMonthlyBps });
  const fee = lateChargesCents(amountCents, "2026-01-01", "2026-01-02", { lateFeeBps, lateInterestMonthlyBps: 0 });
  return { feeCents: fee, interestCents: charges - fee, totalCents: amountCents + charges };
}

/** Commission taken from a sale and what the store receives. */
export function commissionExample(commissionBps: number, saleCents = 100_000) {
  const commissionCents = Math.round(saleCents * commissionBps / 10_000);
  return { commissionCents, storeReceivesCents: saleCents - commissionCents };
}

/** Ways a R$ 300,00 overdue amount is offered (1 = cash), keeping only parts of at least the minimum. */
export function offerOptions(maxInstallments: number, minPartCents: number, overdueCents = 30_000) {
  const counts = Array.from({ length: Math.max(0, maxInstallments - 1) }, (_, index) => index + 2).filter((count) => Math.floor(overdueCents / count) >= minPartCents).slice(0, 5);
  return [1, ...counts].map((count) => ({ count, partCents: Math.ceil(overdueCents / count) }));
}

export const moneyField = (text: string) => { const cents = parseMoneyCents(text); return Number.isSafeInteger(cents) ? cents : null; };

/** Calendar days (YYYY-MM-DD) of a month grid starting on Sunday; null pads the first week. */
export function monthGrid(month: string) {
  const first = new Date(`${month}-01T12:00:00Z`);
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return [...Array.from({ length: first.getUTCDay() }, () => null), ...Array.from({ length: days }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`)];
}
