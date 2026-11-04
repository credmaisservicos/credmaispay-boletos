import type { NextRequest } from "next/server";
import { getAccessContext } from "@/lib/auth/access";
import { cashDay, PAID_METHOD_LABELS, sellerName, type DailyCash } from "@/lib/store/daily-cash";
import { storeCan } from "@/lib/store/permissions";

const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
// A leading = + - @ would run as a spreadsheet formula.
const csvText = (value: string) => `"${/^[=+\-@]/.test(value) ? "'" : ""}${value.replace(/"/g, '""')}"`;

/** CSV of the daily cash close (store session; the database computes the store's own values). */
export async function GET(request: NextRequest) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !context.membership.store_id || !storeCan(context.membership, "financeiro")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const { data: blocked } = await context.client.rpc("store_billing_block", { p_store_id: context.membership.store_id });
  if (blocked === true) return new Response("Loja bloqueada: regularize a mensalidade para exportar.", { status: 403 });
  const day = cashDay(request.nextUrl.searchParams.get("dia"));
  const { data, error } = await context.client.rpc("store_daily_cash", { p_store_id: context.membership.store_id, p_day: day });
  const cash = data as DailyCash | null;
  if (error || !cash) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const line = (group: string, item: string, count: number, cents: number) => [group, csvText(item), String(count), money(Number(cents))].join(";");
  const lines = [["Grupo", "Item", "Quantidade", "Valor (R$)"].join(";"),
    line("Vendas", "Vendas do dia", cash.sales.count, cash.sales.amount_cents),
    line("Vendas", "Entradas previstas nas vendas do dia", cash.sales.count, cash.sales.entry_cents),
    ...cash.entries.map((row) => line("Entradas recebidas", PAID_METHOD_LABELS[row.method], row.count, row.amount_cents)),
    ...cash.installments.map((row) => line("Parcelas recebidas", PAID_METHOD_LABELS[row.method], row.count, row.amount_cents)),
    line("Parcelas de acordo recebidas", "Todas as formas", cash.agreement_installments.count, cash.agreement_installments.amount_cents),
    line("Cancelamentos", "Vendas canceladas no dia", cash.cancellations.count, cash.cancellations.amount_cents),
    line("Repasses", "Gerados no dia", cash.payouts_created.count, cash.payouts_created.amount_cents),
    line("Repasses", "Concluídos no dia", cash.payouts_completed.count, cash.payouts_completed.amount_cents),
    ...cash.sellers.map((row) => line("Vendas por vendedor", sellerName(row.name), row.count, row.amount_cents))];
  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="caixa-${day}.csv"`, "Cache-Control": "no-store" },
  });
}
