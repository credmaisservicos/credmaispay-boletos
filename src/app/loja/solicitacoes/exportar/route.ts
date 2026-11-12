import { getAccessContext } from "@/lib/auth/access";
import { csvDateTime, csvMoney, csvResponse } from "@/lib/csv";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { selectByIds } from "@/lib/queries/batch";
import { loadApplicationRows, loadApprovalValidity } from "@/lib/queries/applications";
import { storeCan } from "@/lib/store/permissions";
import { searchTerm } from "@/lib/security/document-ref.mjs";
import { APPLICATION_STATUS_LABELS, formatCpf, todayInBrazil } from "@/lib/ui/labels";

/** Status groups of the page's chips (same `status` param), so the file matches what is on screen. */
const GROUP_STATUSES: Record<string, string[] | null> = {
  todas: null, acao: ["needs_information", "approved"], andamento: ["submitted", "in_review"], vendidas: ["sale_completed"],
  contrato: ["sale_completed"], expiradas: ["expired"], recusadas: ["rejected"], canceladas: ["cancelled"], rascunhos: ["draft"], arquivadas: null, descartados: ["draft"],
};

/** The store's own requests as CSV (session + RLS; same filters as the page). Selling profiles only: it carries full CPFs. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  const storeId = context?.membership?.store_id;
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !storeId || !storeCan(context.membership, "vender")) return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const { term: rawQuery } = searchTerm(Object.fromEntries(params));
  const q = rawQuery.toLocaleLowerCase("pt-BR"), digits = q.replace(/\D/g, "");
  const requestedStatus = params.get("filtro") ?? "todas";
  const statusKey = requestedStatus in GROUP_STATUSES || APPLICATION_STATUS_LABELS[requestedStatus] ? requestedStatus : "todas";
  const [result, { data: phoneMatches }, { data: members }] = await Promise.all([
    loadApplicationRows(context.client, { storeId, limit: 5000, managementState: statusKey === "arquivadas" ? "archived" : statusKey === "descartados" ? "discarded" : "active", ascending: false, search: digits.length >= 8 ? "" : rawQuery }),
    digits.length >= 8 ? context.client.from("customers").select("id").eq("store_id", storeId).like("phone", `%${digits.slice(-8)}%`).limit(200) : { data: [] as { id: string }[] },
    context.membership.role === "store_admin" ? context.client.rpc("store_member_emails", { p_store_id: storeId }) : { data: [] },
  ]);
  const phoneIds = new Set((phoneMatches ?? []).map((row) => row.id));
  const memberList = (members ?? []) as { user_id: string; email: string }[];
  if (result.error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const day = (value: string | null) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
  const cents = (value: string | null) => value && /^\d{1,9}([.,]\d{1,2})?$/.test(value) ? Math.round(Number(value.replace(",", ".")) * 100) : null;
  const from = day(params.get("de")), to = day(params.get("ate")), minCents = cents(params.get("min")), maxCents = cents(params.get("max"));
  const who = params.get("quem") === "eu" ? context.user.id : memberList.some((member) => member.user_id === params.get("quem")) ? params.get("quem")! : "";
  const statuses = statusKey in GROUP_STATUSES ? GROUP_STATUSES[statusKey] : APPLICATION_STATUS_LABELS[statusKey] ? [statusKey] : null;
  const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const today = todayInBrazil();
  const validUntil = await loadApprovalValidity(context.client, result.rows.filter((row) => row.status === "approved").map((row) => row.id));
  const statusOf = (row: { id: string; status: string }) => row.status === "approved" && (validUntil.get(row.id) ?? today) < today ? "expired" : row.status;
  const atStore = params.get("loja") === "1";
  const order = ["valor", "antigas", "cliente"].includes(params.get("ordem") ?? "") ? params.get("ordem")! : "recentes";
  // "Exportar selecionadas": only these ids (still within the filters and RLS above); invalid ids are ignored.
  const picked = params.getAll("ids").filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)).slice(0, 200);
  const ids = params.has("ids") ? new Set(picked) : null;
  let rows = result.rows.filter((row) => (!q || result.customers.get(row.customer_id)?.toLocaleLowerCase("pt-BR").includes(q)
    || row.protocol.toLocaleLowerCase("pt-BR").includes(q) || (digits.length >= 3 && result.customerCpfs.get(row.customer_id)?.includes(digits)) || phoneIds.has(row.customer_id))
    && (!atStore || (row.customer_waiting && ["submitted", "in_review"].includes(row.status)))
    && (!from || localDay(row.created_at) >= from) && (!to || localDay(row.created_at) <= to)
    && (minCents === null || Number(row.proposed_sale_amount_cents) >= minCents) && (maxCents === null || Number(row.proposed_sale_amount_cents) <= maxCents)
    && (!who || row.created_by === who) && (!statuses || statuses.includes(statusOf(row))) && (!ids || ids.has(row.id)));
  if (statusKey === "contrato") {
    const { data: sales } = await selectByIds<{ id: string; application_id: string }>(context.client, "sales", "id, application_id", rows.map((row) => row.id), "application_id");
    const { data: contracts } = await selectByIds<{ sale_id: string; status: string }>(context.client, "sale_contracts", "sale_id, status", sales.map((row) => row.id), "sale_id");
    const pending = new Set(contracts.filter((row) => row.status === "pending").map((row) => row.sale_id));
    const pendingApps = new Set(sales.filter((row) => pending.has(row.id)).map((row) => row.application_id));
    rows = rows.filter((row) => pendingApps.has(row.id));
  }
  rows.sort((a,b) => order === "valor" ? Number(b.proposed_sale_amount_cents)-Number(a.proposed_sale_amount_cents)
    : order === "antigas" ? a.created_at.localeCompare(b.created_at)
      : order === "cliente" ? (result.customers.get(a.customer_id) ?? "").localeCompare(result.customers.get(b.customer_id) ?? "", "pt-BR")
        : b.created_at.localeCompare(a.created_at));
  return csvResponse("solicitacoes.csv", ["Criada em", "Protocolo", "Cliente", "CPF", "Valor da venda (R$)", "Parcelas", "Valor da parcela (R$)", "Frequência", "Status"],
    rows.map((row) => { const cpf = result.customerCpfs.get(row.customer_id); return [csvDateTime(row.created_at), row.protocol, result.customers.get(row.customer_id) ?? "", cpf ? formatCpf(cpf) : "", csvMoney(row.proposed_sale_amount_cents), row.proposed_installment_count, csvMoney(row.proposed_installment_cents), PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency] ?? row.proposed_payment_frequency, APPLICATION_STATUS_LABELS[statusOf(row)] ?? statusOf(row)]; }));
}
