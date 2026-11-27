import { getAccessContext } from "@/lib/auth/access";
import { storeCan } from "@/lib/store/permissions";
import { loadStorePayouts, readPayoutFilters } from "@/lib/queries/payouts";
import { PAYOUT_STATUS, payoutSourceLabel } from "@/lib/ui/labels";
import { auditedCsvResponse } from "@/lib/csv";

const brazilDateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/** CSV of the store's own payouts with the same filters as the page (session + RLS scoped). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !context.membership.store_id || !storeCan(context.membership, "repasses_ler") || !storeCan(context.membership, "financeiro_exportar")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const storeId = context.membership.store_id;
  const { data: blocked, error: blockedError } = await context.client.rpc("store_billing_block", { p_store_id: storeId });
  if (blockedError || typeof blocked !== "boolean") return new Response("Não foi possível confirmar o acesso da loja. Tente novamente.", { status: 503 });
  if (blocked === true) return new Response("Loja bloqueada: regularize a mensalidade para exportar.", { status: 403 });

  const url = new URL(request.url);
  const filters = readPayoutFilters(Object.fromEntries(url.searchParams));
  const { rows, error } = await loadStorePayouts(context.client, filters);
  if (error) return new Response(error.code === "22023" ? error.message : "Não foi possível confirmar todos os repasses. Tente novamente.",
    { status: error.code === "22023" ? 400 : error.code === "42501" ? 403 : 503 });

  const header = ["Gerado em", "Concluído em", "Cliente", "Protocolo", "Origem", "Valor bruto (R$)", "Comissão (R$)", "Valor repassado (R$)", "Situação", "Previsto para", "Atraso"];
  const lines = rows.map((row) => {
    const status = row.status === "failed" ? "Em revisão" : PAYOUT_STATUS[row.status]?.label ?? row.status;
    return [
      brazilDateTime.format(new Date(row.created_at)),
      row.completed_at ? brazilDateTime.format(new Date(row.completed_at)) : "",
      row.customer_name ?? "",
      row.protocol ?? "",
      payoutSourceLabel(row.source, row.installment_number),
      money(Number(row.gross_cents)),
      money(Number(row.commission_cents)),
      money(Number(row.amount_cents)),
      status,
      row.expected_at ? brazilDateTime.format(new Date(row.expected_at)) : "",
      row.is_late ? "Sim" : row.expected_at ? "Não" : "",
    ];
  });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  return auditedCsvResponse(context.client, request, "loja/repasses", `repasses-${today}.csv`, header, lines);
}
