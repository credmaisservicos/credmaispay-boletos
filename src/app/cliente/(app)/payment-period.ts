export const isMonthPeriod = (value?: string): value is string => /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value ?? "");

export const validPaymentPeriod = (value?: string) => value && (isMonthPeriod(value) || /^[1-9]\d{3}$/.test(value) || value === "d30" || value === "d90") ? value : "all";

export function paymentInPeriod(day: string | null, period: string, today: string) {
  if (period === "all") return true;
  if (!day) return false;
  if (!period.startsWith("d")) return day.startsWith(period);
  const since = new Date(Date.parse(`${today}T12:00:00Z`) - Number(period.slice(1)) * 86_400_000).toISOString().slice(0, 10);
  return day >= since && day <= today;
}
