import { getAccessContext } from "@/lib/auth/access";
import { csvDateTime, csvMoney, auditedCsvResponse } from "@/lib/csv";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { loadApplicationRequestList } from "@/lib/queries/applications";
import { searchTerm } from "@/lib/security/document-ref.mjs";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { storeApplicationAuthor, storeApplicationFilters, type StoreApplicationMember } from "@/lib/store/application-list";
import { storeCan } from "@/lib/store/permissions";
import { APPLICATION_STATUS_LABELS, formatCpf } from "@/lib/ui/labels";

/** The same filters and RLS apply to the CSV as on the page. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  const storeId = context?.membership?.store_id;
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !storeId || !storeCan(context.membership, "propostas_exportar")) return new Response("Acesso negado.", { status: 403 });

  const search = new URL(request.url).searchParams;
  const params = Object.fromEntries(search);
  const { term } = searchTerm(params);
  const { group, args } = storeApplicationFilters(params);
  if (params.filtro !== undefined && params.filtro !== group.key) return new Response("Filtro de situação inválido.", { status: 400 });

  const { data: members, error: membersError } = params.quem && params.quem !== "eu" && context.membership.role === "store_admin"
    ? await context.client.rpc("store_member_emails", { p_store_id: storeId })
    : { data: [], error: null };
  if (membersError) return new Response("Não foi possível verificar a equipe. Tente novamente.", { status: 503 });
  const author = storeApplicationAuthor(params.quem, context.user.id, (members ?? []) as StoreApplicationMember[]);
  if (params.quem && !author) return new Response("Vendedor não encontrado nesta unidade.", { status: 400 });

  const ids = search.has("ids") ? search.getAll("ids").map(parseUnitId).filter(id => id !== null).slice(0, 200) : null;
  const result = await loadApplicationRequestList(context.client, {
    ...args, p_store_id: storeId, p_query: term, p_export: true, p_ids: ids, p_author: author,
  });
  if (result.error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  if (result.count > result.items.length) return new Response("Refine os filtros para exportar até 5.000 solicitações.", { status: 422 });

  return auditedCsvResponse(context.client, request, "loja/solicitacoes", "solicitacoes.csv", ["Criada em", "Protocolo", "Cliente", "CPF", "Valor da venda (R$)", "Parcelas", "Valor da parcela (R$)", "Frequência", "Status"],
    result.items.map(row => [
      csvDateTime(row.created_at), row.protocol, row.customer_name ?? "", row.cpf ? formatCpf(row.cpf) : "",
      csvMoney(row.proposed_sale_amount_cents), row.proposed_installment_count, csvMoney(row.proposed_installment_cents),
      PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency] ?? row.proposed_payment_frequency,
      row.display_status === "expired" ? "Aprovação expirada" : APPLICATION_STATUS_LABELS[row.display_status] ?? row.display_status,
    ]));
}
