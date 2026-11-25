import "server-only";
import type { CustomerOverview, OpenItem } from "./session";
import { localDay } from "@/app/cliente/(app)/format";

export type CustomerPaymentKind = "entry" | "installment" | "agreement";

/** Only recorded dates count toward a month; older entries can have an unknown payment date. */
export function customerPayments(overview: CustomerOverview) {
  return overview.purchases.flatMap((purchase) => [
    ...(purchase.entry_status === "paid" && purchase.entry_cents > 0 ? [{ key: `${purchase.sale_id}-e`, at: purchase.entry_paid_at ?? null, dueOn: null, kind: "entry" as const, label: "Entrada", saleId: purchase.sale_id, product: purchase.product, cents: Number(purchase.entry_cents), receipt: "entrada=1" }] : []),
    ...purchase.installments.filter((item) => item.status === "paid").map((item) => ({ key: `${purchase.sale_id}-${item.number}`, at: item.paid_at, dueOn: item.due_on, kind: "installment" as const, label: `Parcela ${item.number}/${purchase.installment_count}`, saleId: purchase.sale_id, product: purchase.product, cents: Number(item.paid_amount_cents ?? item.amount_cents), receipt: `parcela=${item.number}` })),
    ...(purchase.agreement?.installments ?? []).filter((item) => item.status === "paid").map((item) => ({ key: `${purchase.sale_id}-a${item.number}`, at: item.paid_at, dueOn: item.due_on, kind: "agreement" as const, label: item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`, saleId: purchase.sale_id, product: purchase.product, cents: Number(item.paid_amount_cents ?? item.amount_cents), receipt: `acordo=${item.number}` })),
  ]).sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
}

/** A request for review can exist before an attachment, a response or a recorded payment. */
export function customerPaymentProofs(overview: CustomerOverview) {
  const bySale = new Map(overview.purchases.map((purchase) => [purchase.sale_id, purchase]));
  const byProtocol = new Map(overview.purchases.map((purchase) => [purchase.protocol, purchase]));
  return overview.requests.filter((request) => request.kind === "comprovante").map((request) => {
    const purchase = request.sale_id ? bySale.get(request.sale_id) : byProtocol.get(request.protocol ?? "");
    return {
      key: request.id, saleId: purchase?.sale_id ?? null, product: purchase?.product ?? null,
      day: localDay(request.created_at), answeredDay: request.responded_at ? localDay(request.responded_at) : null,
      status: request.status,
    };
  }).sort((a, b) => b.day.localeCompare(a.day));
}

export function customerMonthSummary(overview: CustomerOverview, items: OpenItem[]) {
  const month = overview.today.slice(0, 7);
  return {
    period: month,
    label: new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`)),
    paid: customerPayments(overview).filter((payment) => payment.at && localDay(payment.at).startsWith(month)).reduce((sum, payment) => sum + payment.cents, 0),
    upcoming: items.filter((item) => !item.late && item.due_on.startsWith(month)).reduce((sum, item) => sum + Number(item.amount_cents), 0),
    overdue: items.filter((item) => item.late).reduce((sum, item) => sum + Number(item.amount_cents), 0),
  };
}

export function paymentHref(item: OpenItem, period?: string) {
  return `/cliente/pagamentos?status=${item.late ? "atraso" : "aberto"}&item=${encodeURIComponent(item.key)}&compra=${encodeURIComponent(item.purchase.sale_id)}${period ? `&periodo=${encodeURIComponent(period)}` : ""}#detalhe`;
}
