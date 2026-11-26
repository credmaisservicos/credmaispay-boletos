const MAX_CENTS = 99_999_999_999;
const ZERO = BigInt(0);
const TWO = BigInt(2);
const BPS_PER_UNIT = BigInt(10_000);

/** @param {number | null} value */
function knownCents(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTS;
}

/** Rounds to the nearest integer, with midpoint ties away from zero.
 * @param {bigint} amount
 * @param {bigint} divisor
 */
function roundRatio(amount, divisor) {
  const absolute = amount < ZERO ? -amount : amount;
  const rounded = (TWO * absolute + divisor) / (TWO * divisor);
  return amount < ZERO ? -rounded : rounded;
}

/** All money is in cents. A missing fee is unknown, while a missing cost only hides contribution and margin.
 * @param {{ saleCents: number | null, feeBps: number | null, fixedFeeCents: number | null, costCents: number | null }} terms
 */
export function calculateSaleOutcome({ saleCents, feeBps, fixedFeeCents, costCents }) {
  if (saleCents === null || !knownCents(saleCents) || saleCents === 0
    || feeBps === null || !Number.isSafeInteger(feeBps) || feeBps < 0 || feeBps > 10_000
    || fixedFeeCents === null || !knownCents(fixedFeeCents)) return null;

  const feeCents = Number(roundRatio(BigInt(saleCents) * BigInt(feeBps), BPS_PER_UNIT)) + fixedFeeCents;
  const netCents = saleCents - feeCents;
  const contributionCents = costCents === null || !knownCents(costCents) ? null : netCents - costCents;
  const marginBps = contributionCents === null ? null : Number(roundRatio(BigInt(contributionCents) * BPS_PER_UNIT, BigInt(saleCents)));
  return { feeCents, netCents, contributionCents, marginBps };
}

/** @param {number | null} priceCents @param {number} commissionRateBps @param {boolean} passToCustomer */
export function calculateCommissionChoice(priceCents, commissionRateBps, passToCustomer) {
  const outcome = calculateSaleOutcome({ saleCents: priceCents, feeBps: commissionRateBps, fixedFeeCents: 0, costCents: null });
  if (!outcome || priceCents === null) return null;
  const customerPriceCents = priceCents + (passToCustomer ? outcome.feeCents : 0);
  if (!knownCents(customerPriceCents)) return null;
  return { commissionCents: outcome.feeCents, customerPriceCents, storeAdvanceCents: customerPriceCents - outcome.feeCents };
}

/** Parses the percentage written by the user into basis points.
 * @param {string} value
 */
export function parseComparisonRate(value) {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bps <= 10_000 ? bps : null;
}

/** Calendar days from an explicitly supplied sale date, independent of timezone.
 * @param {string} day
 * @param {number | null} days
 */
export function estimateSettlementDate(day, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith("0000")
    || days === null || !Number.isSafeInteger(days) || days < 0) return null;
  const date = new Date(`${day}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
  date.setUTCDate(date.getUTCDate() + days);
  if (!Number.isFinite(date.getTime())) return null;
  const result = date.toISOString().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : null;
}
