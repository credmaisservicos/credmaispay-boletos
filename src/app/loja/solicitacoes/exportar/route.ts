import { getAccessContext } from "@/lib/auth/access";
import { csvDateTime, csvMoney, csvResponse } from "@/lib/csv";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { loadApplicationRows } from "@/lib/queries/applications";
import { APPLICATION_STATUS_LABELS, formatCpf } from "@/lib/ui/labels";

/** The store's own requests as CSV (session + RLS; same search text as the page). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  const storeId = context?.membership?.store_id;
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !storeId) return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const result = await loadApplicationRows(context.client, { storeId, limit: 5000, ascending: false, search: (params.get("q") ?? "").slice(0, 100) });
  if (result.error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const from = params.get("de") ?? "", to = params.get("ate") ?? "";
  const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const rows = result.rows.filter((row) => (!from || localDay(row.created_at) >= from) && (!to || localDay(row.created_at) <= to));
  return csvResponse("solicitacoes.csv", ["Criada em", "Protocolo", "Cliente", "CPF", "Valor da venda (R$)", "Parcelas", "Valor da parcela (R$)", "Frequência", "Status"],
    rows.map((row) => { const cpf = result.customerCpfs.get(row.customer_id); return [csvDateTime(row.created_at), row.protocol, result.customers.get(row.customer_id) ?? "", cpf ? formatCpf(cpf) : "", csvMoney(row.proposed_sale_amount_cents), row.proposed_installment_count, csvMoney(row.proposed_installment_cents), PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency] ?? row.proposed_payment_frequency, APPLICATION_STATUS_LABELS[row.status] ?? row.status]; }));
}
