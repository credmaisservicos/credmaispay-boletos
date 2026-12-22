import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadStorePayoutPage, readPayoutFilters } from "./payouts";

const LIMIT = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Area = "store" | "operator";
type RelatedApplication = { id: string; protocol: string; customerName?: string };
type Sale = { id: string; application_id: string; sale_amount_cents: number };
type Installment = { id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; boleto_url: string | null };
type Payout = { id: string; sale_id: string; amount_cents: number };
export type CommerceHit = { id: string; href: string; label: string; detail?: string; amountCents: number };
export const COMMERCE_LABELS = { vendas: "Vendas", boletos: "Parcelas e boletos", antecipacoes: "Antecipações" } as const;
export type CommerceKind = keyof typeof COMMERCE_LABELS;

/** Reuse the search's authorized applications and the store's payout listing scope. */
export async function searchCommerce(client: SupabaseClient, term: string, applications: RelatedApplication[], area: Area, allowed = { sales: true, payouts: true }) {
  const operator = area === "operator";
  const directId = UUID.test(term) ? term : null;
  const applicationIds = [...new Set(applications.map((item) => item.id))].slice(0, 100);
  const digits = term.replace(/\D/g, "");
  const directInstallment = directId ? `id.eq.${directId}` : /^pay_[\w-]+$/.test(term) ? `provider_charge_id.eq.${term}` : /^[\d. -]+$/.test(term) && [44, 47, 48].includes(digits.length) ? `digitable_line.eq.${digits},digitable_line.eq.${term}` : "";
  const saleFields = "id,application_id,sale_amount_cents";
  const installmentFields = "id,sale_id,installment_number,due_on,amount_cents,boleto_url";
  const empty = { data: [], error: null };
  const salesQuery = allowed.sales && (directId || applicationIds.length) ? client.from("sales").select(saleFields) : null;
  const [sales, exactInstallments, storePayouts] = await Promise.all([
    salesQuery ? (directId ? salesQuery.or(`id.eq.${directId},application_id.eq.${directId}`) : salesQuery.in("application_id", applicationIds)).order("created_at", { ascending: false }).limit(LIMIT) : empty,
    allowed.sales && directInstallment ? client.from("installments").select(installmentFields).or(directInstallment).limit(LIMIT) : empty,
    !operator && allowed.payouts && term.length >= 2 ? loadStorePayoutPage(client, readPayoutFilters({ origem: "antecipacao" }), 1, term) : { rows: [], error: null },
  ]);
  const items = (sales.data ?? []) as Sale[];
  const saleIds = items.map((sale) => sale.id);
  const exactBills = (exactInstallments.data ?? []) as Installment[];
  const billSaleIds = [...new Set(exactBills.map((bill) => bill.sale_id).filter((id) => !saleIds.includes(id)))];
  const payoutReference = directId ? `id.eq.${directId}` : /^transfer_[\w-]+$/.test(term) ? `provider_transfer_id.eq.${term}` : "";
  const payoutsQuery = operator && allowed.payouts && (saleIds.length || payoutReference) ? client.from("store_payouts").select("id,sale_id,amount_cents").eq("source", "advance") : null;
  const [linkedBills, billSales, operatorPayouts] = await Promise.all([
    saleIds.length ? client.from("installments").select(installmentFields).in("sale_id", saleIds).order("due_on", { ascending: false }).limit(LIMIT) : empty,
    billSaleIds.length ? client.from("sales").select(saleFields).in("id", billSaleIds) : empty,
    payoutsQuery ? (payoutReference ? payoutsQuery.or([payoutReference, ...saleIds.map((id) => `sale_id.eq.${id}`)].join(",")) : payoutsQuery.in("sale_id", saleIds)).order("created_at", { ascending: false }).limit(LIMIT) : empty,
  ]);
  const matchedSales = new Map([...items, ...((billSales.data ?? []) as Sale[])].map((sale) => [sale.id, sale]));
  const payouts = (operatorPayouts.data ?? []) as Payout[];
  const missingPayoutSales = [...new Set(payouts.map((item) => item.sale_id).filter((id) => !matchedSales.has(id)))];
  const payoutSales = missingPayoutSales.length ? await client.from("sales").select(saleFields).in("id", missingPayoutSales) : empty;
  for (const sale of (payoutSales.data ?? []) as Sale[]) matchedSales.set(sale.id, sale);
  const applicationById = new Map(applications.map((item) => [item.id, item]));
  const unknownApps = [...new Set([...matchedSales.values()].map((sale) => sale.application_id).filter((id) => !applicationById.has(id)))];
  const knownRefs = unknownApps.length ? await client.from("applications").select("id,protocol").in("id", unknownApps) : empty;
  for (const row of (knownRefs.data ?? []) as RelatedApplication[]) applicationById.set(row.id, row);

  const queryError = sales.error || exactInstallments.error || linkedBills.error || billSales.error
    || operatorPayouts.error || payoutSales.error || storePayouts.error || knownRefs.error;
  // Do not expose partial financial search results. A failed join can otherwise
  // look like a valid empty section and hide records the operator is looking for.
  if (queryError) return { vendas: [], boletos: [], antecipacoes: [], error: true };

  const detail = (applicationId: string) => {
    const app = applicationById.get(applicationId);
    return app ? [app.customerName, app.protocol].filter(Boolean).join(" · ") : undefined;
  };
  const saleHref = (id: string) => operator ? `/operador/solicitacoes/${id}?aba=venda` : `/loja/solicitacoes/${id}/venda`;
  const vendas = [...matchedSales.values()].slice(0, LIMIT).map((sale): CommerceHit => ({ id: sale.id, href: saleHref(sale.application_id), label: "Venda", detail: detail(sale.application_id), amountCents: sale.sale_amount_cents }));
  const boletos = [...new Map([...exactBills, ...((linkedBills.data ?? []) as Installment[])].map((bill) => [bill.id, bill])).values()].flatMap((bill): CommerceHit[] => {
    const sale = matchedSales.get(bill.sale_id);
    if (!sale) return [];
    const href = operator ? `${saleHref(sale.application_id)}#venda` : `/loja/solicitacoes/${sale.application_id}#parcelas`;
    return [{ id: bill.id, href, label: `${bill.boleto_url ? "Boleto" : "Parcela"} ${bill.installment_number}`, detail: [detail(sale.application_id), bill.due_on.split("-").reverse().join("/")].filter(Boolean).join(" · "), amountCents: bill.amount_cents }];
  }).slice(0, LIMIT);
  const antecipacoes = operator ? payouts.flatMap((payout): CommerceHit[] => {
    const sale = matchedSales.get(payout.sale_id);
    if (!sale) return [];
    const protocol = applicationById.get(sale.application_id)?.protocol;
    const href = protocol ? `/operador/repasses?${new URLSearchParams({ q: protocol })}#historico` : saleHref(sale.application_id);
    return [{ id: payout.id, href, label: "Antecipação", detail: detail(sale.application_id), amountCents: payout.amount_cents }];
  }) : storePayouts.rows.slice(0, LIMIT).map((payout): CommerceHit => {
    const query = new URLSearchParams({ origem: "antecipacao", ...(payout.protocol ? { q: payout.protocol } : {}) });
    return { id: payout.id, href: `/loja/repasses?${query}#extrato`, label: "Antecipação", amountCents: payout.amount_cents, detail: [payout.customer_name, payout.protocol].filter(Boolean).join(" · ") };
  });
  return { vendas, boletos, antecipacoes, error: false };
}
