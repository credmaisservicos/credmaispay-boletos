import { CustomerManagementMenu } from "@/components/customer-management-menu";
import Link from "next/link";
import { Download, FilePlus2, Search, UserRound } from "lucide-react";
import { ApplicationStatus, ErrorNote } from "@/components/ui";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { hideCpf, hidePhone } from "@/lib/ui/masks";


export default async function StoreCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; pagina?: string; filtro?: string; bairro?: string; valor?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStore();
  const canExport = storeCan(membership, "vender") && storeCan(membership, "financeiro");
  const params = await searchParams;
  const rawQuery = (params.q ?? "").trim().slice(0, 100);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  // Filters and paging run in the database (the caller's row-level security applies), so every customer is reachable.
  const neighborhoodKey = (value: string | null) => (value ?? "").trim().toLocaleLowerCase("pt-BR");
  const bairro = neighborhoodKey(params.bairro ?? "").slice(0, 100);
  const minSpentCents = /^\d{1,9}([.,]\d{1,2})?$/.test(params.valor ?? "") ? Math.round(Number(params.valor!.replace(",", ".")) * 100) : null;
  const filter = ["atraso", "recorrentes", "aniversario", "aniversario_hoje", "inativos", "lembretes", "arquivados"].includes(params.filtro ?? "") ? params.filtro! : "";
  const birthday = filter === "aniversario" || filter === "aniversario_hoje";
  const PAGE = 50;
  type CustomerRow = { id: string; full_name: string; cpf: string; phone: string; neighborhood: string | null; city: string | null; created_at: string; birth_date: string | null; purchase_count: number; spent_cents: number; is_late: boolean; last_status: string | null; last_at: string | null; application_count: number; total_count: number };
  const listArgs = { p_store_id: storeId, p_query: rawQuery, p_neighborhood: bairro, p_min_spent_cents: minSpentCents };
  const [{ data: list, error }, { data: lateList }, { data: hoods }] = await Promise.all([
    client.rpc("store_customer_list", { ...listArgs, p_filter: filter, p_page: Math.max(1, Number(params.pagina) || 1), p_page_size: PAGE }),
    client.rpc("store_customer_list", { ...listArgs, p_filter: "atraso", p_page: 1, p_page_size: 1 }),
    client.rpc("store_customer_neighborhoods", { p_store_id: storeId }),
  ]);
  const rows = (list ?? []) as CustomerRow[];
  const { data: actionStates, error: actionStatesError } = rows.length && storeCan(membership, "vender")
    ? await client.from("customers").select("id, archived_at").in("id", rows.map((row) => row.id))
    : { data: [], error: null };
  const archivedById = new Map((actionStates ?? []).map((row) => [String(row.id), Boolean(row.archived_at)]));
  const total = Number(rows[0]?.total_count ?? 0);
  const lateCount = Number((lateList as CustomerRow[] | null)?.[0]?.total_count ?? 0);
  const neighborhoods = ((hoods ?? []) as { neighborhood: string }[]).map((row) => row.neighborhood);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(pages, Math.max(1, Number(params.pagina) || 1));
  const link = (extra: Record<string, string>) => { const search = new URLSearchParams(); if (rawQuery) search.set("q", rawQuery); if (params.filtro) search.set("filtro", params.filtro); if (bairro) search.set("bairro", params.bairro!); if (minSpentCents !== null) search.set("valor", params.valor!); for (const [key, value] of Object.entries(extra)) { if (value) search.set(key, value); else search.delete(key); } const value = search.toString(); return value ? `/loja/clientes?${value}` : "/loja/clientes"; };

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Clientes</h1><p>Clientes cadastrados nesta loja, com o histórico de solicitações e compras.</p></div>
      <div className="inline-actions">{storeCan(membership, "vender") && <Link className="button-primary" href="/loja/clientes/novo">Cadastrar cliente</Link>}<Link className="button-secondary" href="/loja/clientes/importar">Importar planilha</Link>{canExport && <a className="button-secondary" href={`/loja/clientes/exportar${link({ pagina: "" }).replace("/loja/clientes", "")}`} title="Exporta com a busca e os filtros aplicados"><Download size={14} /> Exportar CSV</a>}</div></div>
    <section className="panel">
      <div className="panel-header"><div><h2>Cadastro de clientes</h2><p>Somente clientes desta loja, em ordem alfabética</p></div><span className="count-pill">{total}</span></div>
      <form method="get" className="search-form" role="search">
        <label className="screen-reader-only" htmlFor="customer-search">Buscar por nome, CPF ou celular</label>
        <input id="customer-search" name="q" type="search" defaultValue={rawQuery} placeholder="Nome, CPF ou celular" />
        {params.filtro && <input type="hidden" name="filtro" value={params.filtro} />}
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
        <details className="w-full" open={Boolean(bairro || minSpentCents !== null)}><summary className="table-link cursor-pointer disclosure-button">Mais filtros</summary><div className="search-form mt-2">
        <label className="screen-reader-only" htmlFor="customer-neighborhood">Bairro</label>
        <select id="customer-neighborhood" name="bairro" defaultValue={neighborhoods.find((name) => neighborhoodKey(name) === bairro) ?? ""}><option value="">Todos os bairros</option>{neighborhoods.map((name) => <option key={name} value={name}>{name}</option>)}</select>
        <label className="screen-reader-only" htmlFor="customer-spent">Comprou a partir de (R$)</label>
        <input id="customer-spent" name="valor" inputMode="decimal" defaultValue={params.valor ?? ""} placeholder="Comprou a partir de R$" className="!max-w-[170px]" />
        <button className="button-secondary" type="submit">Aplicar</button></div></details>
        {(rawQuery || bairro || minSpentCents !== null) && <Link className="button-secondary" href={params.filtro ? `/loja/clientes?filtro=${encodeURIComponent(params.filtro)}` : "/loja/clientes"}>Limpar</Link>}
      </form>
      <nav className="chip-row" aria-label="Filtros"><Link className="filter-chip" href={link({ filtro: "arquivados", pagina: "" })} aria-current={params.filtro === "arquivados" ? "true" : undefined}>Arquivados</Link><Link className="filter-chip" href={link({ filtro: "", pagina: "" })} aria-current={!params.filtro ? "true" : undefined}>Todos</Link><Link className="filter-chip" href={link({ filtro: "recorrentes", pagina: "" })} aria-current={params.filtro === "recorrentes" ? "true" : undefined}>Recorrentes</Link><Link className="filter-chip" href={link({ filtro: "atraso", pagina: "" })} aria-current={params.filtro === "atraso" ? "true" : undefined}>Com parcela em atraso <span className="chip-count">{lateCount}</span></Link><Link className="filter-chip" href={link({ filtro: "aniversario_hoje", pagina: "" })} aria-current={params.filtro === "aniversario_hoje" ? "true" : undefined}>Aniversário hoje</Link><Link className="filter-chip" href={link({ filtro: "aniversario", pagina: "" })} aria-current={params.filtro === "aniversario" ? "true" : undefined}>Aniversariantes do mês</Link><Link className="filter-chip" href={link({ filtro: "lembretes", pagina: "" })} aria-current={params.filtro === "lembretes" ? "true" : undefined}>Com lembrete</Link><Link className="filter-chip" href={link({ filtro: "inativos", pagina: "" })} aria-current={params.filtro === "inativos" ? "true" : undefined}>Sem compra há 6 meses</Link></nav>
      {filter === "lembretes" && <p className="status-explainer px-4">Clientes com lembrete aberto nas notas (“Lembrar em”). Abra o cliente e marque como feito depois do contato.</p>}
      {(birthday || params.filtro === "inativos") && <p className="status-explainer px-4">{birthday ? "Mande um parabéns com uma condição especial: o botão WhatsApp abre a mensagem pronta." : "Clientes que não pedem crédito há mais de 6 meses: chame para uma nova compra."}</p>}
      {error && <ErrorNote>Não foi possível carregar os clientes.</ErrorNote>}
      {!error && rows.length === 0 && (q
        ? <div className="empty-state"><p>Nenhum cliente encontrado. Se for a primeira compra, faça uma nova solicitação.</p><Link href="/loja/solicitacoes/nova" className="button-primary mt-4"><FilePlus2 size={14} /> Nova solicitação</Link></div>
        : filter || bairro || minSpentCents !== null
          ? <div className="empty-state"><p>Nenhum cliente neste filtro.</p><Link href="/loja/clientes" className="button-secondary mt-3">Ver todos os clientes</Link></div>
          : <div className="empty-state"><p>Nenhum cliente cadastrado ainda. Cadastre um cliente ou importe a sua lista de clientes.</p><div className="inline-actions mt-4 justify-center"><Link href="/loja/solicitacoes/nova" className="button-primary"><FilePlus2 size={14} /> Nova solicitação</Link><Link href="/loja/clientes/importar" className="button-secondary">Importar planilha</Link></div></div>)}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table store-cards min-w-[720px]">
        <thead><tr><th>Cliente</th><th>Contato</th><th>Propostas</th><th>Última proposta</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{rows.map((customer) => {
          const info = customer.last_status ? { status: customer.last_status, created_at: customer.last_at!, count: customer.application_count } : null;
          return <tr key={customer.id}>
            <td><Link href={`/loja/clientes/${customer.id}`} className="row-title"><UserRound size={12} className="mr-1 inline" />{customer.full_name}</Link><small>CPF {hideCpf(customer.cpf)}{Number(customer.spent_cents) ? ` · comprou ${formatCents(Number(customer.spent_cents))}` : ""}{customer.purchase_count >= 2 && <span className="priority-tag !bg-[var(--good-soft)] !text-[var(--good)]">Recorrente · {customer.purchase_count} compras</span>}{customer.is_late && <span className="priority-tag !bg-[var(--bad-soft)] !text-[var(--bad)]">Parcela em atraso</span>}</small><Link href={`/loja/clientes/${customer.id}`} className="button-primary !min-h-8 !px-3 !mt-1.5 md:!hidden">Ver cliente</Link></td>
            <td>{hidePhone(customer.phone)}<small>{[customer.neighborhood, customer.city].filter(Boolean).join(" · ")}{(birthday || params.filtro === "inativos") && customer.phone.replace(/\D/g, "").length >= 10 ? <> · <a className="table-link" target="_blank" rel="noreferrer" href={`https://wa.me/55${customer.phone.replace(/\D/g, "")}?text=${encodeURIComponent(birthday ? `Feliz aniversário, ${customer.full_name.split(" ")[0]}! A ${storeName} preparou uma condição especial para você comprar no crediário este mês. Passe aqui!` : `Olá, ${customer.full_name.split(" ")[0]}! Sentimos sua falta na ${storeName}. Temos novidades e você pode comprar no crediário de novo. Quer ver?`)}`}>WhatsApp</a></> : null}</small></td>
            <td>{info?.count ?? 0}</td>
            <td>{info ? <><ApplicationStatus status={info.status} store /><small>{formatDateTime(info.created_at)}</small></> : <span className="text-muted">—</span>}</td>
            <td className="text-right"><div className="inline-actions"><Link href={`/loja/clientes/${customer.id}`} className="table-link action-control">Ver cliente</Link>{storeCan(membership,"vender") && !actionStatesError && archivedById.has(customer.id) && <CustomerManagementMenu id={customer.id} archived={archivedById.get(customer.id)!}/>}</div></td>
          </tr>;
        })}</tbody>
      </table></div>}
      {pages > 1 && <nav className="audit-pager" aria-label="Páginas">{page > 1 ? <Link className="button-secondary" href={link({ pagina: String(page - 1) })}>Anterior</Link> : <span />}<span>Página {page} de {pages}</span>{page < pages ? <Link className="button-secondary" href={link({ pagina: String(page + 1) })}>Próxima</Link> : <span />}</nav>}
    </section>
  </div>;
}
