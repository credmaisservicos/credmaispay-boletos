import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { csvDateTime, csvMoney, auditedCsvResponse } from "@/lib/csv";
import { loadOperatorPayoutPage, readOperatorPayoutFilters } from "@/lib/operator/payouts";
import { PAYOUT_STATUS } from "@/lib/ui/labels";

/** Payouts with the same filters as the page, as CSV (operator session + RLS; paged past the 1000-row limit). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const url = new URL(request.url).searchParams;
  const filters = readOperatorPayoutFilters({ filtro: url.get("filtro") ?? undefined, loja: url.get("loja") ?? undefined, de: url.get("de") ?? undefined, ate: url.get("ate") ?? undefined, q: url.get("q") ?? undefined });
  const { rows: data, error } = await loadOperatorPayoutPage(context.client, filters, 1, true);
  if (error) return new Response(error.code === "54000" ? "O filtro supera 20.000 antecipações. Reduza o período ou a busca; nenhum arquivo parcial foi gerado." : "Não foi possível gerar o arquivo. Tente novamente.", { status: error.code === "54000" ? 413 : error.code === "42501" ? 403 : 503 });
  return auditedCsvResponse(context.client, request, "operador/repasses", "antecipacoes.csv", ["Gerado em", "Loja", "Cliente", "Protocolo", "Origem", "Valor (R$)", "Situação", "Tentativas", "Erro", "Transferência no banco", "Concluído em"],
    data.map((row) => {
      return [csvDateTime(row.created_at), row.store_name ?? "", row.customer_name ?? "", row.protocol ?? "", row.source === "advance" ? "Antecipação da venda" : row.source === "entry" ? "Entrada" : row.source === "agreement" ? "Acordo" : "Parcela",
        csvMoney(row.amount_cents), PAYOUT_STATUS[row.status]?.label ?? row.status, row.attempts, row.last_error_code ?? "", row.provider_transfer_id ?? "", csvDateTime(row.completed_at)];
    }));
}
