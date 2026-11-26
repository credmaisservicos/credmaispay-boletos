import { getAccessContext } from "@/lib/auth/access";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { csvDateTime, csvMoney, auditedCsvResponse } from "@/lib/csv";
import { operatorApplicationGroup } from "@/lib/operator/application-list";
import { operatorCan } from "@/lib/operator/permissions";
import { loadApplicationRequestList } from "@/lib/queries/applications";
import { searchTerm } from "@/lib/security/document-ref.mjs";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { APPLICATION_STATUS_LABELS, formatCpf } from "@/lib/ui/labels";

/** Credit operators and administrators: up to 5,000 requests under the same filters and RLS as the page. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role ?? "admin", "credit")) return new Response("Acesso negado.", { status: 403 });

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const { term } = searchTerm(params);
  const group = operatorApplicationGroup(params.filtro);
  const result = await loadApplicationRequestList(context.client, {
    p_operator: true, p_export: true, p_store_id: parseUnitId(params.loja), p_query: term, p_statuses: group.statuses,
  });
  if (result.error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  if (result.count > result.items.length) return new Response("Refine os filtros para exportar até 5.000 solicitações.", { status: 422 });

  return auditedCsvResponse(context.client, request, "operador/solicitacoes", `solicitacoes-${group.key}.csv`,
    ["Protocolo", "Cliente", "CPF", "Loja", "Valor (R$)", "Condição", "Situação", "Analista", "Enviada em"],
    result.items.map(row => [
      row.protocol, row.customer_name ?? "Cliente", row.cpf ? formatCpf(row.cpf) : "", row.store_name ?? "Loja", csvMoney(row.proposed_sale_amount_cents),
      `${row.proposed_installment_count} × ${csvMoney(row.proposed_installment_cents)} · ${frequencyLabel(row.proposed_payment_frequency)}`,
      APPLICATION_STATUS_LABELS[row.status] ?? row.status, row.assigned_to ? row.analyst_name ?? "Equipe" : "", csvDateTime(row.submitted_at ?? row.created_at),
    ]));
}
