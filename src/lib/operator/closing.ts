import { formatCents } from "@/lib/ui/labels";
import { closingReceivedCents, closingResultCents } from "@/lib/operator/finance-view";

export type Closing = {
  month: string; installments_cents: number; installments_count: number; late_charges_cents: number; entries_cents: number; agreements_cents: number;
  payouts_generated_cents: number; commission_cents: number; payouts_completed_cents: number; fees_cents: number;
  sales_count: number; sales_cents: number; financed_cents: number; overdue_cents: number; open_cents: number;
  asaas_refunds_cents?: number;
};

export function closingLines(closing: Closing): [string, number, string?][] {
  const refunds = Number(closing.asaas_refunds_cents ?? 0);
  return [
    ["Recebido de parcelas", Number(closing.installments_cents), `${closing.installments_count} parcela(s)`],
    ["  dos quais multa e juros", Number(closing.late_charges_cents)],
    ["Recebido de entradas", Number(closing.entries_cents)],
    ["Recebido de acordos", Number(closing.agreements_cents)],
    ...(refunds ? [["Estornos Asaas conciliados", -refunds] satisfies [string, number]] : []),
    ["Total líquido recebido dos clientes", closingReceivedCents(closing)],
    ["Antecipações geradas às lojas", -Number(closing.payouts_generated_cents)],
    ["  comissão descontada nas antecipações", Number(closing.commission_cents)],
    ["Mensalidades e setup recebidos", Number(closing.fees_cents)],
    ["Resultado bruto da CredCompras", closingResultCents(closing), "recebido líquido − antecipações + mensalidades"],
    ["Antecipações efetivamente enviadas no mês", Number(closing.payouts_completed_cents)],
    ["Vendas no mês", Number(closing.sales_cents), `${closing.sales_count} venda(s) · ${formatCents(Number(closing.financed_cents))} financiado`],
    ["Vencido e não pago (hoje)", Number(closing.overdue_cents), `de ${formatCents(Number(closing.open_cents))} em aberto`],
  ];
}
