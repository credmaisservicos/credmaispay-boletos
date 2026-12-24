import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { auditDataExport } from "@/lib/csv";
import { numericRows, reportPeriod, type AgingRow, type MonthRow } from "@/lib/queries/reports";
import { readPortfolioFilter } from "@/lib/operator/portfolio-report";

const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const cell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Operator-only CSV (semicolon, pt-BR decimals): monthly results, then the receivables aging. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const params = new URL(request.url).searchParams;
  const { from, to } = reportPeriod(params.get("periodo") ?? undefined);
  const filters = readPortfolioFilter({ loja: params.get("loja") ?? undefined, segmento: params.get("segmento") ?? undefined });
  if (!filters.valid) return new Response("Filtros inválidos.", { status: 400 });
  const [{ data: monthData, error: monthError }, { data: agingData, error: agingError }] = await Promise.all([
    context.client.rpc("financial_report", { p_from: from, p_to: to, p_store_id: filters.store, p_segment: filters.segment }),
    context.client.rpc("receivables_aging"),
  ]);
  if (monthError || agingError) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const months = numericRows<MonthRow>(monthData);
  const aging = numericRows<AgingRow>(agingData);
  const lines = [
    [
      "Mês",
      "Parcelas recebidas (R$)",
      "Multa e juros (R$)",
      "Entradas (R$)",
      "Antecipações geradas (R$)",
      "Comissão (R$)",
      "Mensalidades (R$)",
      "Resultado de caixa (R$)",
    ].join(";"),
    ...months.map((row) =>
      [
        row.month.slice(0, 7),
        money(row.installments_received_cents),
        money(row.late_charges_cents),
        money(row.entries_received_cents),
        money(row.payouts_generated_cents),
        money(row.commission_cents),
        money(row.fees_received_cents),
        money(row.credmais_revenue_cents),
      ]
        .map(cell)
        .join(";"),
    ),
    "",
    ["Loja", "A vencer (R$)", "1-30 dias (R$)", "31-60 dias (R$)", "61-90 dias (R$)", "Mais de 90 (R$)", "Parcelas vencidas"].join(";"),
    ...aging.map((row) =>
      [
        row.store_name,
        money(row.current_cents),
        money(row.d1_30_cents),
        money(row.d31_60_cents),
        money(row.d61_90_cents),
        money(row.d90_plus_cents),
        String(row.overdue_count),
      ]
        .map(cell)
        .join(";"),
    ),
  ];
  return (
    (await auditDataExport(context.client, request, "operador/relatorios", months.length + aging.length)) ??
    new Response(`﻿${lines.join("\r\n")}\r\n`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="relatorio-financeiro-${from}-a-${to}.csv"`,
        "Cache-Control": "no-store, private",
      },
    })
  );
}
