/** Operational alerts of one store. They only point the team to what needs a look; nothing here blocks or scores credit. */
export type StoreAlert = { key: string; label: string; tone: "bad" | "warn" };
export type StoreHealthInput = {
  active: boolean;
  /** `null` when the billing check failed: unknown is never shown as clear. */
  blocked: boolean | null;
  hasPayout: boolean;
  missingFields: number;
  openCents: number;
  overdueCents: number;
  sold30Cents: number;
  /** `YYYY-MM-DD` of the registration and of today (Brazil time). */
  createdOn: string;
  today: string;
};

const NO_SALES_AFTER_DAYS = 30;
const HIGH_OVERDUE_PERCENT = 20;
const day = (value: string) => Date.parse(`${value.slice(0, 10)}T12:00:00Z`);

export function storeAlerts(input: StoreHealthInput): StoreAlert[] {
  if (!input.active) return [{ key: "inactive", label: "Loja suspensa", tone: "bad" }];
  const alerts: StoreAlert[] = [];
  if (input.blocked === true) alerts.push({ key: "blocked", label: "Bloqueada: adesão em atraso", tone: "bad" });
  if (input.blocked === null) alerts.push({ key: "billing_unknown", label: "Situação financeira indisponível", tone: "warn" });
  if (!input.hasPayout) alerts.push({ key: "no_payout", label: "Sem conta de recebimento", tone: "bad" });
  if (input.missingFields > 0) alerts.push({ key: "incomplete", label: "Cadastro incompleto", tone: "warn" });
  if (input.overdueCents > 0) {
    const high = input.overdueCents * 100 >= input.openCents * HIGH_OVERDUE_PERCENT;
    const percent = input.openCents > 0 ? Math.round(input.overdueCents * 100 / input.openCents) : 100;
    alerts.push(high ? { key: "overdue_high", label: `Vencido em ${percent}% da carteira`, tone: "bad" } : { key: "overdue", label: "Parcelas vencidas", tone: "warn" });
  }
  const ageDays = Math.floor((day(input.today) - day(input.createdOn)) / 86_400_000);
  if (input.sold30Cents <= 0 && ageDays >= NO_SALES_AFTER_DAYS) alerts.push({ key: "no_sales", label: "Sem vendas em 30 dias", tone: "warn" });
  return alerts;
}

/** Summary for color and sorting: "critical" has at least one bad alert, "attention" only warnings. */
export function storeHealthLevel(alerts: StoreAlert[]): "ok" | "attention" | "critical" {
  return alerts.some((alert) => alert.tone === "bad") ? "critical" : alerts.length ? "attention" : "ok";
}

/** Digits of a Brazilian phone ready for tel:/wa.me (adds 55 when the number has no country code), or null. */
export function phoneDigits(value: string | null | undefined): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits.length === 12 || digits.length === 13 ? (digits.startsWith("55") ? digits : null) : null;
}
