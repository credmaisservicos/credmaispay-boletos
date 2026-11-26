import { getAccessContext } from "@/lib/auth/access";
import { auditDataExport } from "@/lib/csv";
import { storeCan } from "@/lib/store/permissions";
import { filterReceivables, readReceivableFilters, type ReceivableRow } from "@/lib/store/receivable-filters";
import { todayInBrazil } from "@/lib/ui/labels";

const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const monthLabel = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}T12:00:00Z`));

/** CSV of the receivables calendar (store session; the database computes the store's own values). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !context.membership.store_id || !storeCan(context.membership, "financeiro_ler") || !storeCan(context.membership, "financeiro_exportar")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const { data: blocked, error: blockedError } = await context.client.rpc("store_billing_block", { p_store_id: context.membership.store_id });
  if (blockedError || typeof blocked !== "boolean") return new Response("Não foi possível confirmar o acesso da loja. Tente novamente.", { status: 503 });
  if (blocked === true) return new Response("Loja bloqueada: regularize a mensalidade para exportar.", { status: 403 });
  const { data, error } = await context.client.rpc("store_receivables_calendar");
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const params = new URL(request.url).searchParams;
  // Existing CSV bookmarks without filters keep exporting the complete calendar.
  const filters = readReceivableFilters({ meses: params.get("meses") ?? "todos", filtro: params.get("filtro") ?? "todas" });
  const rows = filterReceivables((data ?? []) as ReceivableRow[], filters, todayInBrazil());
  const lines = [["Mês", "Situação", "Parcelas", "Valor líquido (R$)"].join(";"),
    ...rows.map((row) => [monthLabel(row.month), row.late ? "Em atraso" : "A vencer", String(row.items), money(Number(row.cents))].join(";"))];
  return (await auditDataExport(context.client, request, "loja/recebiveis", rows.length)) ?? new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=\"recebiveis.csv\"", "Cache-Control": "no-store" },
  });
}
