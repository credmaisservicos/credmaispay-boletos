import { frequencyLabel } from "@/lib/billing/payment-terms";
import type { StoreQuotation } from "@/lib/store-modules";
import { formatCents, formatDay } from "@/lib/ui/labels";

export function quotationShareable(quote: Pick<StoreQuotation, "stage" | "valid_until">, today: string) {
  return (quote.stage === "open" || quote.stage === "sent") && quote.valid_until >= today;
}

type Terms = Pick<StoreQuotation, "description" | "amount_cents" | "entry_cents" | "installment_count" | "payment_frequency" | "valid_until">;

/** The shareable terms exclude customer details and the store's internal follow-up. */
export function quotationShareLines(storeName: string, quote: Terms) {
  return [
    `Orçamento · ${storeName}`,
    `Produto ou serviço: ${quote.description}`,
    `Valor da compra: ${formatCents(Number(quote.amount_cents))}`,
    `Entrada prevista: ${formatCents(Number(quote.entry_cents))}`,
    `Pagamento solicitado: ${quote.installment_count} ${quote.installment_count === 1 ? "parcela" : "parcelas"} · ${frequencyLabel(quote.payment_frequency)}`,
    `Válido até ${formatDay(quote.valid_until)}`,
    "O parcelamento e os encargos serão confirmados na proposta após a análise de crédito.",
  ];
}
