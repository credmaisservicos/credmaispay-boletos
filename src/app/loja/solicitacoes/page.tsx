import Link from "next/link";
import { FilePlus2, Search } from "lucide-react";
import { ApplicationStatus, ErrorNote, FilterChips } from "@/components/ui";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { loadApplicationRows, loadApprovalValidity } from "@/lib/queries/applications";
import { requireStore } from "@/lib/store/context";
import { APPLICATION_STATUS_LABELS, formatCents, formatCpf, formatDateTime, todayInBrazil } from "@/lib/ui/labels";

const GROUPS: { key: string; label: string; statuses: string[] | null }[] = [
  { key: "todas", label: "Todas", statuses: null },
  { key: "acao", label: "Precisa de ação", statuses: ["needs_information", "approved"] },
  { key: "andamento", label: "Em análise", statuses: ["submitted", "in_review"] },
  { key: "vendidas", label: "Vendas concluídas", statuses: ["sale_completed"] },
  { key: "expiradas", label: "Aprovação expirada", statuses: ["expired"] },
  { key: "recusadas", label: "Recusadas", statuses: ["rejected"] },
  { key: "canceladas", label: "Canceladas", statuses: ["cancelled"] },
  { key: "rascunhos", label: "Rascunhos", statuses: ["draft"] },
];

export default async function StoreApplicationsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { client, storeId } = await requireStore();
  const params = await searchParams;
  const rawQuery = (params.q ?? "").trim().slice(0, 100);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const digits = q.replace(/\D/g, "");
  const group = GROUPS.find((item) => item.key === params.status)
    ?? (params.status && APPLICATION_STATUS_LABELS[params.status] ? { key: params.status, label: APPLICATION_STATUS_LABELS[params.status], statuses: [params.status] } : GROUPS[0]);

  const result = await loadApplicationRows(client, { storeId, limit: 500, ascending: false, search: rawQuery });
  // Approvals past their validity are not actionable: they get their own filter and a new-request action.
  const today = todayInBrazil();
  const validUntil = await loadApprovalValidity(client, result.rows.filter((row) => row.status === "approved").map((row) => row.id));
  const expired = new Set([...validUntil].filter(([, until]) => until < today).map(([id]) => id));
  const statusOf = (row: { id: string; status: string }) => row.status === "approved" && expired.has(row.id) ? "expired" : row.status;
  const matchesQuery = result.rows.filter((row) => !q
    || result.customers.get(row.customer_id)?.toLocaleLowerCase("pt-BR").includes(q)
    || row.protocol.toLocaleLowerCase("pt-BR").includes(q)
    || (digits.length >= 3 && result.customerCpfs.get(row.customer_id)?.includes(digits)));
  const rows = group.statuses ? matchesQuery.filter((row) => group.statuses!.includes(statusOf(row))) : matchesQuery;
  const hrefFor = (key: string, withQuery = true) => {
    const search = new URLSearchParams();
    if (key !== "todas") search.set("status", key);
    if (rawQuery && withQuery) search.set("q", rawQuery);
    const value = search.toString();
    return value ? `/loja/solicitacoes?${value}` : "/loja/solicitacoes";
  };

  return <div className="page-content">
    <div className="page-heading">
      <div><p className="eyebrow">Área da loja</p><h1>Solicitações</h1><p>Pesquise por nome, CPF ou protocolo. Os dados são limitados à sua loja.</p></div>
      <Link href="/loja/solicitacoes/nova" className="button-primary"><FilePlus2 size={15} /> Nova solicitação</Link>
    </div>
    <section className="panel">
      <div className="panel-header"><div><h2>Histórico de solicitações</h2><p>Até 500 solicitações mais recentes</p></div><span className="count-pill">{rows.length}</span></div>
      <form method="get" className="search-form" role="search">
        {group.key !== "todas" && <input type="hidden" name="status" value={group.key} />}
        <label className="screen-reader-only" htmlFor="store-search">Buscar por cliente, CPF ou protocolo</label>
        <input id="store-search" name="q" type="search" defaultValue={rawQuery} placeholder="Nome, CPF ou protocolo" />
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
        {rawQuery && <Link className="button-secondary" href={hrefFor(group.key, false)}>Limpar</Link>}
      </form>
      <FilterChips active={group.key} items={GROUPS.map((item) => ({
        key: item.key, label: item.label, href: hrefFor(item.key),
        count: item.statuses ? matchesQuery.filter((row) => item.statuses!.includes(statusOf(row))).length : matchesQuery.length,
      }))} />
      {result.error && <ErrorNote>Falha ao carregar solicitações. Atualize a página.</ErrorNote>}
      {!result.error && rows.length === 0 && <p className="empty-state">{q ? "Nenhuma solicitação corresponde à busca." : "Nenhuma solicitação neste filtro."}</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[760px]">
        <thead><tr><th>Cliente / protocolo</th><th>Proposta</th><th>Status</th><th>Criada em</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{rows.map((row) => {
          const cpf = result.customerCpfs.get(row.customer_id);
          const status = statusOf(row);
          const action = status === "expired"
            ? { href: `/loja/solicitacoes/nova?cliente=${row.customer_id}`, label: "Nova solicitação" }
            : row.status === "needs_information"
            ? { href: `/loja/solicitacoes/${row.id}`, label: "Ver pedido" }
            : row.status === "draft"
              ? { href: `/loja/solicitacoes/nova?retomar=${row.id}`, label: "Continuar" }
              : { href: `/loja/solicitacoes/${row.id}`, label: row.status === "approved" ? "Concluir venda" : "Abrir" };
          return <tr key={row.id}>
            <td><Link href={`/loja/solicitacoes/${row.id}`} className="row-title">{result.customers.get(row.customer_id) ?? "Cliente"}</Link><small>{row.protocol}{cpf ? ` · CPF ${formatCpf(cpf)}` : ""}</small></td>
            <td><strong className="block">{formatCents(row.proposed_sale_amount_cents)}</strong><small>{row.proposed_installment_count} × {formatCents(row.proposed_installment_cents)} · {PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency]}</small></td>
            <td>{status === "expired" ? <span className="status-pill status-review">Aprovação expirada</span> : <ApplicationStatus status={row.status} />}</td>
            <td className="text-muted">{formatDateTime(row.created_at)}</td>
            <td className="text-right"><Link href={action.href} className={(row.status === "approved" && status !== "expired") || row.status === "needs_information" ? "button-primary !min-h-8 !px-3" : "table-link"}>{action.label}</Link></td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
  </div>;
}
