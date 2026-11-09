import type { StoreQuotation } from "@/lib/store-modules";

/** Desired principal conditions only; the proposal form applies current rates. */
export function StoreModuleTerms({ value, maxInstallments = 48 }: { value?: Partial<StoreQuotation>; maxInstallments?: number }) {
  return <>
    <label>Produto ou descrição<textarea name="description" minLength={3} maxLength={300} rows={2} required defaultValue={value?.description} /></label>
    <label>Valor da compra (R$)<input name="amount" inputMode="decimal" required maxLength={16} placeholder="1.500,00" defaultValue={value?.amount_cents === undefined ? "" : (Number(value.amount_cents) / 100).toFixed(2)} /></label>
    <label>Entrada desejada (R$)<input name="entry" inputMode="decimal" required maxLength={16} defaultValue={(Number(value?.entry_cents ?? 0) / 100).toFixed(2)} /></label>
    <label>Quantidade de parcelas<input name="count" type="number" min={1} max={maxInstallments} required defaultValue={value?.installment_count ?? Math.min(6, maxInstallments)} /></label>
    <label>Frequência<select name="frequency" defaultValue={value?.payment_frequency ?? "monthly"}><option value="monthly">Mensal</option><option value="fortnightly">Quinzenal</option><option value="weekly">Semanal</option></select></label>
  </>;
}
