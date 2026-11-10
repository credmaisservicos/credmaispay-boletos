import type { StoreQuotation } from "@/lib/store-modules";

/** Desired principal conditions only; the proposal form applies current rates. */
export function StoreModuleTerms({ value, rawValues, maxInstallments = 48, variant = "customer" }: { value?: Partial<StoreQuotation>; rawValues?: Record<string, string>; maxInstallments?: number; variant?: "store" | "customer" }) {
  const fieldClass = variant === "store" ? "form-field" : undefined;
  return <>
    <label className={variant === "store" ? "form-field form-field-wide" : undefined}>Produto ou descrição<textarea name="description" minLength={3} maxLength={300} rows={2} required defaultValue={rawValues?.description ?? value?.description} /></label>
    <label className={fieldClass}>Valor da compra (R$)<input name="amount" inputMode="decimal" required maxLength={16} placeholder="1.500,00" defaultValue={rawValues?.amount ?? (value?.amount_cents === undefined ? "" : (Number(value.amount_cents) / 100).toFixed(2))} /></label>
    <label className={fieldClass}>Entrada desejada (R$)<input name="entry" inputMode="decimal" required maxLength={16} defaultValue={rawValues?.entry ?? (Number(value?.entry_cents ?? 0) / 100).toFixed(2)} /></label>
    <label className={fieldClass}>Quantidade de parcelas<input name="count" type="number" min={1} max={maxInstallments} required defaultValue={rawValues?.count ?? value?.installment_count ?? Math.min(6, maxInstallments)} /></label>
    <label className={fieldClass}>Frequência<select name="frequency" defaultValue={rawValues?.frequency ?? value?.payment_frequency ?? "monthly"}><option value="monthly">Mensal</option><option value="fortnightly">Quinzenal</option><option value="weekly">Semanal</option></select></label>
  </>;
}
