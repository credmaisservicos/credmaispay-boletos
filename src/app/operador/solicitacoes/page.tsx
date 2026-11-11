import { RankBars, SegmentBar } from "@/components/charts";
import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { Search } from "lucide-react";
import { ApplicationStatus, ErrorNote, FilterChips } from "@/components/ui";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { loadApplicationRows } from "@/lib/queries/applications";
import { formatCents, formatCpf, formatDateTime } from "@/lib/ui/labels";

const GROUPS: { key: string; label: string; statuses: string[] | null }[] = [
  { key: "todas", label: "Todas", statuses: null },
  { key: "abertas", label: "Abertas", statuses: ["submitted", "in_review", "needs_information"] },
  { key: "aprovadas", label: "Aprovadas", statuses: ["approved"] },
  { key: "vendidas", label: "Vendas concluídas", statuses: ["sale_completed"] },
  { key: "recusadas", label: "Recusadas", statuses: ["rejected", "cancelled"] },
  { key: "rascunhos", label: "Rascunhos", statuses: ["draft"] },
];

export default async function OperatorApplicationsPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; loja?: string; pagina?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const rawQuery = queryText(params.q);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const digits = q.replace(/\D/g, "");
  const group = GROUPS.find((item) => item.key === params.filtro) ?? GROUPS[0];
  const storeFilter = params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : undefined;

  // The search runs in the database (customer, CPF or protocol), so older requests are found too.
  const result = await loadApplicationRows(client, { limit: 3000, ascending: false, storeId: storeFilter, search: rawQuery });
  const matches = result.rows.filter((row) => !q
    || [result.customers.get(row.customer_id), row.protocol, result.stores.get(row.store_id)].some((value) => value?.toLocaleLowerCase("pt-BR").includes(q))
    || (digits.length >= 3 && result.customerCpfs.get(row.customer_id)?.includes(digits)));
  const filtered = group.statuses ? matches.filter((row) => group.statuses!.includes(row.status)) : matches;
  const pageSize = 50;
  const page = Math.min(positivePage(params.pagina), Math.max(1, Math.ceil(filtered.length / pageSize)));
  const rows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const hrefFor = (key: string, pageNumber = 1) => {
    const search = new URLSearchParams();
    if (key !== "todas") search.set("filtro", key);
    if (rawQuery) search.set("q", rawQuery);
    if (storeFilter) search.set("loja", storeFilter);
    if (pageNumber > 1) search.set("pagina", String(pageNumber));
    const value = search.toString();
    return value ? `/operador/solicitacoes?${value}` : "/operador/solicitacoes";
  };
  const storeName = storeFilter ? result.stores.get(storeFilter) : undefined;

  return <div className="page-content">
    <div className="page-heading">
      <div><p className="eyebrow">Análise de crédito</p><h1>Todas as solicitações</h1><p>{storeFilter ? `Registros da loja ${storeName ?? ""}.` : "Consulte os registros de todas as lojas."}</p></div>
      {storeFilter && <Link href="/operador/solicitacoes" className="button-secondary">Ver todas as lojas</Link>}
    </div>
    <div className="archive-band">
      <section className="panel"><SegmentBar title="Panorama" caption={`${matches.length} solicitação(ões) · ${formatCents(matches.reduce((sum, row) => sum + Number(row.proposed_sale_amount_cents), 0))} propostos`} parts={GROUPS.filter((item) => item.statuses).map((item, index) => {
        const rowsOf = matches.filter((row) => item.statuses!.includes(row.status));
        return { label: item.label, value: rowsOf.length, display: String(rowsOf.length), detail: formatCents(rowsOf.reduce((sum, row) => sum + Number(row.proposed_sale_amount_cents), 0)), color: ["var(--chart-3)", "var(--chart-1)", "var(--chart-2)", "var(--chart-4)", "var(--muted)"][index] };
      })} /></section>
      <section className="panel"><RankBars title="Lojas que mais enviam" empty="Nenhuma ficha enviada ainda." rows={[...new Set(matches.map((row) => row.store_id))].map((id) => ({ key: id, label: result.stores.get(id) ?? "Loja", href: `/operador/solicitacoes?loja=${id}`, value: matches.filter((row) => row.store_id === id).length, display: `${matches.filter((row) => row.store_id === id).length} ficha(s)` })).sort((a, b) => b.value - a.value).slice(0, 6)} /></section>
    </div>
    <section className="panel">
      <div className="panel-header"><div><h2>Todas as solicitações</h2><p>Até 3.000 solicitações mais recentes</p></div><span className="count-pill">{filtered.length}</span></div>
      <form method="get" className="search-form" role="search">
        {group.key !== "todas" && <input type="hidden" name="filtro" value={group.key} />}
        {storeFilter && <input type="hidden" name="loja" value={storeFilter} />}
        <label className="screen-reader-only" htmlFor="operator-search">Buscar cliente, CPF, protocolo ou loja</label>
        <input id="operator-search" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente, CPF, protocolo ou loja" />
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
      </form>
      <FilterChips active={group.key} items={GROUPS.map((item) => ({
        key: item.key, label: item.label, href: hrefFor(item.key),
        count: item.statuses ? matches.filter((row) => item.statuses!.includes(row.status)).length : matches.length,
      }))} />
      {result.error && <ErrorNote>Falha ao carregar solicitações.</ErrorNote>}
      {!result.error && rows.length === 0 && <p className="empty-state">Nenhuma solicitação encontrada.</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[860px]">
        <thead><tr><th>Cliente / protocolo</th><th>Loja</th><th>Proposta</th><th>Status</th><th>Recebida</th></tr></thead>
        <tbody>{rows.map((row) => {
          const cpf = result.customerCpfs.get(row.customer_id);
          return <tr key={row.id}>
            <td><Link href={`/operador/solicitacoes/${row.id}`} className="row-title">{result.customers.get(row.customer_id) ?? "Cliente"}</Link><small>{row.protocol}{cpf ? ` · CPF ${formatCpf(cpf)}` : ""}</small><small className="md:!hidden">{result.stores.get(row.store_id) ?? "Loja"} · <strong>{formatCents(row.proposed_sale_amount_cents)}</strong></small><span className="md:!hidden"><ApplicationStatus status={row.status} /></span></td>
            <td><Link href={`/operador/lojas/${row.store_id}`} className="text-muted underline-offset-2 hover:underline">{result.stores.get(row.store_id) ?? "Loja"}</Link></td>
            <td><strong className="block">{formatCents(row.proposed_sale_amount_cents)}</strong><small>{row.proposed_installment_count} × {formatCents(row.proposed_installment_cents)} · {frequencyLabel(row.proposed_payment_frequency)}</small></td>
            <td><ApplicationStatus status={row.status} /></td>
            <td className="text-muted">{formatDateTime(row.submitted_at ?? row.created_at)}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      <ListPagination page={page} count={filtered.length} pageSize={pageSize} href={(next) => hrefFor(group.key, next)} label="Páginas de solicitações" />
    </section>
  </div>;
}
