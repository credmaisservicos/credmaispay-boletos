import type { NextRequest } from "next/server";
import { getAccessContext } from "@/lib/auth/access";
import { cashDay, PAID_METHOD_LABELS, RETAIL_METHOD_LABELS, sellerName, type DailyCash } from "@/lib/store/daily-cash";
import { storeCan } from "@/lib/store/permissions";
import { auditedCsvResponse, csvDateTime, csvMoney } from "@/lib/csv";
import { CASH_MOVEMENT_LABELS, loadCashRegister, readCashRegisterPeriod } from "@/lib/store/cash-register";
import { todayInBrazil } from "@/lib/ui/labels";

const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/** CSV of the daily cash close (store session; the database computes the store's own values). */
export async function GET(request: NextRequest) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !context.membership.store_id || !storeCan(context.membership, "caixa_ler") || !storeCan(context.membership, "financeiro_exportar")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const { data: blocked, error: blockedError } = await context.client.rpc("store_billing_block", { p_store_id: context.membership.store_id });
  if (blockedError || typeof blocked !== "boolean") return new Response("Não foi possível confirmar o acesso da loja. Tente novamente.", { status: 503 });
  if (blocked === true) return new Response("Loja bloqueada: regularize a mensalidade para exportar.", { status: 403 });
  const params = request.nextUrl.searchParams;
  if (params.get("movimentos") === "1") {
    const period = readCashRegisterPeriod(Object.fromEntries(params), todayInBrazil());
    const { data, error } = await loadCashRegister(context.client, period, 1, true);
    if (error?.code === "22023") return new Response("Confira o período informado.", { status: 400 });
    if (error?.code === "42501") return new Response("Acesso negado.", { status: 403 });
    if (!data) return new Response("Não foi possível confirmar os movimentos do caixa.", { status: 503 });
    const moneyOrBlank = (cents: number | null) => cents === null ? "" : csvMoney(cents);
    return auditedCsvResponse(context.client, request, "loja/caixa", `movimentos-caixa-${period.from}-${period.to}.csv`,
      ["Data e hora", "Movimento", "Sessão", "Valor (R$)", "Saldo esperado (R$)", "Diferença (R$)", "Motivo"], data.rows.map(row => [
        csvDateTime(row.happened_at), CASH_MOVEMENT_LABELS[row.kind], row.session_id, csvMoney(row.amount_cents),
        moneyOrBlank(row.expected_cents), moneyOrBlank(row.difference_cents), row.reason,
      ]));
  }
  const day = cashDay(params.get("dia"));
  const { data, error } = await context.client.rpc("store_daily_cash", { p_store_id: context.membership.store_id, p_day: day });
  const cash = data as DailyCash | null;
  if (error || !cash) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const retailSales = cash.retail_sales;
  const canReadPayouts = storeCan(context.membership, "repasses_ler");
  if (!cash.sales || !cash.cancellations || (canReadPayouts && (!cash.payouts_created || !cash.payouts_completed)) || !cash.agreement_installments || !retailSales || !Array.isArray(retailSales.methods) || !Array.isArray(cash.entries) || !Array.isArray(cash.installments) || !Array.isArray(cash.sellers)) {
    return new Response("Não foi possível confirmar todos os valores do caixa. Nenhum arquivo parcial foi gerado.", { status: 503 });
  }
  const line = (group: string, item: string, count: number, cents: number) => [group, item, String(count), money(Number(cents))];
  const lines = [["Grupo", "Item", "Quantidade", "Valor (R$)"],
    line("Vendas", "Vendas do dia", cash.sales.count, cash.sales.amount_cents),
    line("Vendas", "Entradas previstas nas vendas do dia", cash.sales.count, cash.sales.entry_cents),
    ...cash.entries.map((row) => line("Entradas recebidas", PAID_METHOD_LABELS[row.method], row.count, row.amount_cents)),
    ...cash.installments.map((row) => line("Parcelas recebidas", PAID_METHOD_LABELS[row.method], row.count, row.amount_cents)),
    line("Parcelas de acordo recebidas", "Todas as formas", cash.agreement_installments.count, cash.agreement_installments.amount_cents),
    line("Vendas pagas pela loja", "Total", retailSales.count, retailSales.amount_cents),
    ...retailSales.methods.map((row) => line("Vendas pagas pela loja", RETAIL_METHOD_LABELS[row.method], row.count, row.amount_cents)),
    line("Cancelamentos", "Vendas canceladas no dia", cash.cancellations.count, cash.cancellations.amount_cents),
    ...(canReadPayouts ? [line("Repasses", "Gerados no dia", cash.payouts_created.count, cash.payouts_created.amount_cents),
      line("Repasses", "Concluídos no dia", cash.payouts_completed.count, cash.payouts_completed.amount_cents)] : []),
    ...cash.sellers.map((row) => line("Vendas por vendedor", sellerName(row.name), row.count, row.amount_cents))];
  return auditedCsvResponse(context.client, request, "loja/caixa", `caixa-${day}.csv`, lines[0], lines.slice(1));
}
