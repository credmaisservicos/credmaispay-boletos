import { getAccessContext } from "@/lib/auth/access";
import { csvDateTime, csvMoney, csvResponse } from "@/lib/csv";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { selectByIds } from "@/lib/queries/batch";
import { loadApplicationRows, loadApprovalValidity } from "@/lib/queries/applications";
import { storeCan } from "@/lib/store/permissions";
import { APPLICATION_STATUS_LABELS, formatCpf, todayInBrazil } from "@/lib/ui/labels";

/** Status groups of the page's chips (same `status` param), so the file matches what is on screen. */
const GROUP_STATUSES: Record<string, string[] | null> = {
  todas: null, acao: ["needs_information", "approved"], andamento: ["submitted", "in_review"], vendidas: ["sale_completed"],
  contrato: ["sale_completed"], expiradas: ["expired"], recusadas: ["rejected"], canceladas: ["cancelled"], rascunhos: ["draft"],
};

/** The store's own requests as CSV (session + RLS; same filters as the page). Selling profiles only: it carries full CPFs. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  const storeId = context?.membership?.store_id;
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !storeId || !storeCan(context.membership, "vender")) return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const rawQuery = (params.get("q") ?? "").trim().slice(0, 100);
  const result = await loadApplicationRows(context.client, { storeId, limit: 5000, ascending: false, search: rawQuery });
  if (result.error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const day = (value: string | null) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
  const cents = (value: string | null) => value && /^\d{1,9}([.,]\d{1,2})?$/.test(value) ? Math.round(Number(value.replace(",", ".")) * 100) : null;
  const from = day(params.get("de")), to = day(params.get("ate")), minCents = cents(params.get("min")), maxCents = cents(params.get("max"));
  const who = params.get("quem") === "eu" ? context.user.id : context.membership.role === "store_admin" ? params.get("quem") ?? "" : "";
  const statusKey = params.get("status") ?? "todas";
  const statuses = statusKey in GROUP_STATUSES ? GROUP_STATUSES[statusKey] : APPLICATION_STATUS_LABELS[statusKey] ? [statusKey] : null;
  const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const today = todayInBrazil();
  const validUntil = await loadApprovalValidity(context.client, result.rows.filter((row) => row.status === "approved").map((row) => row.id));
  const statusOf = (row: { id: string; status: string }) => row.status === "approved" && (validUntil.get(row.id) ?? today) < today ? "expired" : row.status;
  let rows = result.rows.filter((row) => (!from || localDay(row.created_at) >= from) && (!to || localDay(row.created_at) <= to)
    && (minCents === null || Number(row.proposed_sale_amount_cents) >= minCents) && (maxCents === null || Number(row.proposed_sale_amount_cents) <= maxCents)
    && (!who || row.created_by === who) && (!statuses || statuses.includes(statusOf(row))));
  if (statusKey === "contrato") {
    const { data: sales } = await selectByIds<{ id: string; application_id: string }>(context.client, "sales", "id, application_id", rows.map((row) => row.id), "application_id");
    const { data: contracts } = await selectByIds<{ sale_id: string; status: string }>(context.client, "sale_contracts", "sale_id, status", sales.map((row) => row.id), "sale_id");
    const pending = new Set(contracts.filter((row) => row.status === "pending").map((row) => row.sale_id));
    const pendingApps = new Set(sales.filter((row) => pending.has(row.id)).map((row) => row.application_id));
    rows = rows.filter((row) => pendingApps.has(row.id));
  }
  return csvResponse("solicitacoes.csv", ["Criada em", "Protocolo", "Cliente", "CPF", "Valor da venda (R$)", "Parcelas", "Valor da parcela (R$)", "Frequência", "Status"],
    rows.map((row) => { const cpf = result.customerCpfs.get(row.customer_id); return [csvDateTime(row.created_at), row.protocol, result.customers.get(row.customer_id) ?? "", cpf ? formatCpf(cpf) : "", csvMoney(row.proposed_sale_amount_cents), row.proposed_installment_count, csvMoney(row.proposed_installment_cents), PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency] ?? row.proposed_payment_frequency, APPLICATION_STATUS_LABELS[statusOf(row)] ?? statusOf(row)]; }));
}
