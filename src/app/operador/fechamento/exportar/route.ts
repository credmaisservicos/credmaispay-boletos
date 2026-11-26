import { getAccessContext } from "@/lib/auth/access";
import type { SupabaseClient } from "@supabase/supabase-js";
import { auditDataExport, csvDateTime, csvMoney, auditedCsvResponse } from "@/lib/csv";
import { CLOSING_CATEGORIES, readClosingComparisons } from "@/lib/operator/closing-reconciliation";
import { operatorCan } from "@/lib/operator/permissions";
import { todayInBrazil } from "@/lib/ui/labels";
import { operatorMonthRange } from "@/lib/operator-modules";
import { closingLines, type Closing } from "@/lib/operator/closing";

/** CSV of the monthly closing (operator session; the database checks finance/admin). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const month = params.get("mes") ?? "";
  if (!operatorMonthRange(month)) return new Response("Mês inválido.", { status: 400 });
  if (params.get("tipo") === "conferencia") {
    if (!operatorCan(context.membership.operator_role ?? "admin", "finance")) return new Response("Acesso negado.", { status: 403 });
    if (month < "2020-01" || month > todayInBrazil().slice(0, 7)) return new Response("Mês inválido.", { status: 400 });
    return exportComparison(context.client, request, month);
  }
  const { data, error } = await context.client.rpc("monthly_closing", { p_month: `${month}-01` });
  if (error || !data) return new Response("Não foi possível gerar o arquivo.", { status: error?.code === "42501" ? 403 : 500 });
  const lines = [["Item", "Valor (R$)", "Observação"].join(";"),
    ...closingLines(data as Closing).map(([name, cents, note]) => [name.trim(), (cents / 100).toFixed(2).replace(".", ","), note ?? ""].join(";"))];
  return (await auditDataExport(context.client, request, "operador/fechamento", lines.length - 1)) ?? new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="fechamento-${month}.csv"`, "Cache-Control": "no-store" },
  });
}

async function exportComparison(client: SupabaseClient, request: Request, month: string) {
  const report = await readClosingComparisons(month);
  if (report.status === "limit") return new Response("O mês excede o limite de conferência. Consulte os históricos.", { status: 413 });
  if (report.status !== "ok") return new Response("A conferência deste mês está indisponível.", { status: 503 });
  const money = (value: number | null) => value === null ? "" : csvMoney(value);
  const rows = report.rows.map((row) => [
    month, CLOSING_CATEGORIES[row.category].label, csvDateTime(row.date), row.reference,
    money(row.bank), money(row.internal), row.difference === null ? "" : money(Math.abs(row.difference)),
    row.difference === null ? "Sem par comprovado" : row.difference === 0 ? "Valores iguais" : row.difference > 0 ? "Asaas acima" : "Sistema acima",
    row.detail, row.bankHref ?? "", row.internalHref ?? "",
  ]);
  if (report.receiptFees !== null) rows.push([month, "Tarifas de recebimento (total)", "", "", money(report.receiptFees), "", "", "Fonte única", "Tarifas registradas no recibo Asaas", "", ""]);
  return auditedCsvResponse(client, request, "operador/fechamento", `conferencia-${month}.csv`, [
    "Mês", "Tipo", "Data do registro", "Referência", "Asaas (R$)", "Sistema (R$)", "Diferença absoluta (R$)", "Situação", "Observação", "Registro Asaas", "Registro no sistema",
  ], rows);
}
