/**
 * Brazilian money text to integer cents: "1.500,50", "1500,50", "1500.50" and "1500" all work (a dot followed by
 * exactly three digits is a thousands separator). Returns NaN for anything else.
 */
export function parseMoneyCents(value: string) {
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(value.trim().replace(/^R\$\s*/, "").replace(/\.(?=\d{3}(\D|$))/g, ""));
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : Number.NaN;
}

/** Percent text ("12", "12,5", "12.50") to integer basis points; NaN for anything else or above `maxBps` (100% by default). */
export function percentToBps(value: string, maxBps = 10_000) {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return Number.NaN;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bps <= maxBps ? bps : Number.NaN;
}
