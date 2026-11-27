import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { csvDay, csvMoney, auditedCsvResponse } from "@/lib/csv";
import { lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { todayInBrazil } from "@/lib/ui/labels";

/** Overdue installments of every store as CSV, with the amount updated to today (operator session). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  // Personal data of every store's customers: finance and admin only (the page hides the link for the others).
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) return new Response("Acesso negado.", { status: 403 });
  if (new URL(request.url).searchParams.get("cpf_completo") === "1" && !operatorCan(context.membership.operator_role, "admin")) return new Response("Acesso negado.", { status: 403 });
  const today = todayInBrazil();
  const [{ data, error }, { data: settings, error: policyError }] = await Promise.all([
    // Paged reads: one request returns at most 1000 rows.
    selectAllPages<{ id: string; store_id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; boleto_url: string | null }>((start, end) => context.client.from("installments").select("id, store_id, sale_id, installment_number, due_on, amount_cents, boleto_url")
      .not("status", "in", "(paid,cancelled)").lt("due_on", today).order("due_on").order("id").range(start, end)),
    context.client.rpc("collection_policy_calendar"),
  ]);
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const rows = data ?? [];
  if (!settings || policyError) return new Response("Calendário de cobrança indisponível.", { status: 503 });
  const sales = await loadSaleContexts(context.client, rows.map((row) => row.sale_id));
  const [{ data: stores }, { data: customers }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(context.client, "stores", "id, name", rows.map((row) => row.store_id)),
    selectByIds<{ id: string; phone: string; email: string; cpf: string }>(context.client, "customers", "id, phone, email, cpf", [...sales.values()].flatMap((sale) => sale.customerId ? [sale.customerId] : [])),
  ]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const customer = new Map(customers.map((row) => [row.id, row]));
  const days = (due: string) => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 86_400_000);
  return auditedCsvResponse(context.client, request, "operador/vencidas", "parcelas-vencidas.csv", ["Cliente", "CPF", "Telefone", "E-mail", "Protocolo", "Loja", "Parcela", "Vencimento", "Dias de atraso", "Valor (R$)", "Atualizado hoje (R$)", "Boleto"],
    rows.map((row) => {
      const sale = sales.get(row.sale_id);
      const person = customer.get(sale?.customerId ?? "");
      return [sale?.customerName ?? "", person?.cpf ?? "", person?.phone ?? "", person?.email ?? "", sale?.protocol ?? "", storeName.get(row.store_id) ?? "", `${row.installment_number}/${sale?.installmentCount ?? ""}`, csvDay(row.due_on), days(row.due_on), csvMoney(row.amount_cents), csvMoney(Number(row.amount_cents) + lateChargesCents(Number(row.amount_cents), row.due_on, today, readCollectionPolicy(settings, sale ?? null))), row.boleto_url ? "registrado" : "sem boleto"];
    }));
}
