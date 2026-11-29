import type { MessageValues } from "./templates";

/** One claimed "payment received" message, as returned by claim_payment_receipts. */
export type PaymentReceiptRow = {
  receipt_id: string; channel: "email" | "whatsapp"; customer_email: string | null; customer_phone: string; customer_name: string;
  amount_cents: number; paid_amount_cents: number | null; label: string; protocol: string;
  sale_id: string; paid_at: string | null; paid_method: string | null; open_count: number; open_cents: number;
  next_due_on: string | null; next_amount_cents: number | null; receipt_token: string;
};

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const day = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
const dueDay = (date: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
const joinLabels = (labels: string[]) => labels.length <= 1 ? labels.join("") : `${labels.slice(0, -1).join(", ")} e ${labels.at(-1)}`;

/**
 * Payments of the same purchase claimed together (a payoff or a Pix for several installments) become one message
 * per channel instead of one per installment. The balance comes from the database at claim time.
 */
export function groupPaymentReceipts(rows: PaymentReceiptRow[]) {
  const groups = new Map<string, PaymentReceiptRow[]>();
  for (const row of rows) groups.set(`${row.sale_id}:${row.channel}`, [...(groups.get(`${row.sale_id}:${row.channel}`) ?? []), row]);
  return [...groups.values()];
}

export function paymentReceiptValues(group: PaymentReceiptRow[], baseUrl: string): MessageValues {
  const first = group[0];
  const paid = group.reduce((total, row) => total + Number(row.paid_amount_cents ?? row.amount_cents), 0);
  const labels = group.map((row) => row.label);
  const paidAt = group.map((row) => row.paid_at).filter((value): value is string => Boolean(value)).sort().at(-1);
  const method = group.every((row) => row.paid_method === "manual") ? "registrado pela loja ou pela CredMaisPay" : "boleto ou Pix";
  const balance = Number(first.open_count) === 0 ? "Compra quitada. Não há mais parcelas em aberto."
    : `Ainda em aberto: ${first.open_count} ${Number(first.open_count) === 1 ? "parcela" : "parcelas"}, ${money(Number(first.open_cents))}.`
      + (first.next_due_on && first.next_amount_cents != null ? ` Próxima: ${money(Number(first.next_amount_cents))} em ${dueDay(first.next_due_on)}.` : "");
  return {
    nome: first.customer_name.split(" ")[0] || "cliente", valor: money(paid), vencimento: "", valor_atualizado: "", encargos: "",
    link: "", linha_digitavel: "", protocolo: first.protocol,
    parcela: group.length > 1 ? `${labels.length} parcelas (${joinLabels(labels)})` : labels[0],
    data_pagamento: paidAt ? day(paidAt) : "", forma_pagamento: method, saldo: balance,
    link_comprovante: baseUrl ? `${baseUrl}/recibo/${first.receipt_token}` : "",
  };
}
