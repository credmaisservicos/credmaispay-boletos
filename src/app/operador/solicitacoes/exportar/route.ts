import { getAccessContext } from "@/lib/auth/access";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { csvDateTime, csvMoney, csvResponse } from "@/lib/csv";
import { filterApplications } from "@/lib/operator/application-list";
import { operatorCan } from "@/lib/operator/permissions";
import { loadApplicationRows } from "@/lib/queries/applications";
import { selectByIds } from "@/lib/queries/batch";
import { searchTerm } from "@/lib/security/document-ref.mjs";
import { APPLICATION_STATUS_LABELS, formatCpf } from "@/lib/ui/labels";

const EXPORT_LIMIT = 5000;

/** Credit operators and administrators: CSV of the whole filtered requests list (same q or sealed ref, filtro and loja as the page; RLS applies; at most 5000 rows). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role ?? "admin", "credit")) return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const loja = params.get("loja") ?? "";
  const storeId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(loja) ? loja : undefined;
  const { term: rawQuery } = searchTerm(Object.fromEntries(params));

  const result = await loadApplicationRows(context.client, { limit: EXPORT_LIMIT, ascending: false, storeId, search: rawQuery });
  if (result.error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const { group, filtered } = filterApplications(result, rawQuery, params.get("filtro") ?? undefined);
  const rows = filtered.slice(0, EXPORT_LIMIT);

  const { data: assignments } = await selectByIds<{ application_id: string; user_id: string }>(context.client, "application_assignments", "application_id, user_id", rows.map((row) => row.id), "application_id");
  const { data: analysts } = await selectByIds<{ user_id: string; display_name: string | null }>(context.client, "user_memberships", "user_id, display_name", assignments.map((row) => row.user_id), "user_id");
  const analystName = new Map(analysts.map((row) => [row.user_id, row.display_name ?? "Operador"]));
  const ownerOf = new Map(assignments.map((row) => [row.application_id, analystName.get(row.user_id) ?? "Equipe"]));

  return csvResponse(`solicitacoes-${group.key}.csv`,
    ["Protocolo", "Cliente", "CPF", "Loja", "Valor (R$)", "Condição", "Situação", "Analista", "Enviada em"],
    rows.map((row) => {
      const cpf = result.customerCpfs.get(row.customer_id);
      return [row.protocol, result.customers.get(row.customer_id) ?? "Cliente", cpf ? formatCpf(cpf) : "", result.stores.get(row.store_id) ?? "Loja", csvMoney(row.proposed_sale_amount_cents),
        `${row.proposed_installment_count} × ${csvMoney(row.proposed_installment_cents)} · ${frequencyLabel(row.proposed_payment_frequency)}`,
        APPLICATION_STATUS_LABELS[row.status] ?? row.status, ownerOf.get(row.id) ?? "", csvDateTime(row.submitted_at ?? row.created_at)];
    }));
}
