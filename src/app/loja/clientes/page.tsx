import { queryText } from "@/lib/ui/search-params.mjs";
import { ActionMenu } from "@/components/action-menu";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeContactPhone, storeListPage } from "@/lib/store/list-filters";
import { CustomerManagementMenu } from "@/components/customer-management-menu";
import Link from "next/link";
import { Download, FilePlus2, Search } from "lucide-react";
import { ApplicationStatus, ErrorNote } from "@/components/ui";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { hideCpf, hidePhone } from "@/lib/ui/masks";


export default async function StoreCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; pagina?: string; filtro?: string; bairro?: string; valor?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStore();
  const canSell = storeCan(membership, "vender");
  const canExport = storeCan(membership, "vender") && storeCan(membership, "financeiro");
  const params = await searchParams;
  const rawQuery = queryText(params.q);

  // Filters and paging run in the database (the caller's row-level security applies), so every customer is reachable.
  const neighborhoodKey = (value: string | null) => (value ?? "").trim().toLocaleLowerCase("pt-BR");
  const bairro = neighborhoodKey(params.bairro ?? "").slice(0, 100);
  const minSpentCents = /^\d{1,9}([.,]\d{1,2})?$/.test(params.valor ?? "") ? Math.round(Number(params.valor!.replace(",", ".")) * 100) : null;
  const filter = ["atraso", "recorrentes", "aniversario", "aniversario_hoje", "inativos", "lembretes", "arquivados"].includes(params.filtro ?? "") ? params.filtro! : "";
  const birthday = filter === "aniversario" || filter === "aniversario_hoje";
  const PAGE = 50;
  type CustomerRow = { id: string; full_name: string; cpf: string; phone: string; neighborhood: string | null; city: string | null; created_at: string; birth_date: string | null; purchase_count: number; spent_cents: number; is_late: boolean; last_status: string | null; last_at: string | null; application_count: number; total_count: number };
  const listArgs = { p_store_id: storeId, p_query: rawQuery, p_neighborhood: bairro, p_min_spent_cents: minSpentCents };
  const requestedPage = storeListPage(params.pagina);
  const [initial, { data: lateList }, { data: hoods }] = await Promise.all([
    client.rpc("store_customer_list", { ...listArgs, p_filter: filter, p_page: requestedPage, p_page_size: PAGE }),
    client.rpc("store_customer_list", { ...listArgs, p_filter: "atraso", p_page: 1, p_page_size: 1 }),
    client.rpc("store_customer_neighborhoods", { p_store_id: storeId }),
  ]);
  let { data: list, error } = initial;
  let actualPage = requestedPage;
  if (!error && requestedPage > 1 && !(list as CustomerRow[] | null)?.length) {
    const first = await client.rpc("store_customer_list", { ...listArgs, p_filter: filter, p_page: 1, p_page_size: PAGE });
    list = first.data; error = first.error; actualPage = 1;
  }
  const rows = (list ?? []) as CustomerRow[];
  const { data: actionStates, error: actionStatesError } = rows.length && storeCan(membership, "vender")
    ? await client.from("customers").select("id, archived_at").in("id", rows.map((row) => row.id))
    : { data: [], error: null };
  const archivedById = new Map((actionStates ?? []).map((row) => [String(row.id), Boolean(row.archived_at)]));
  const total = Number(rows[0]?.total_count ?? 0);
  const lateCount = Number((lateList as CustomerRow[] | null)?.[0]?.total_count ?? 0);
  const neighborhoods = ((hoods ?? []) as { neighborhood: string }[]).map((row) => row.neighborhood);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(pages, actualPage);
  const link = (extra: Record<string, string>) => { const search = new URLSearchParams(); if (rawQuery) search.set("q", rawQuery); if (params.filtro) search.set("filtro", params.filtro); if (bairro) search.set("bairro", params.bairro!); if (minSpentCents !== null) search.set("valor", params.valor!); for (const [key, value] of Object.entries(extra)) { if (value) search.set(key, value); else search.delete(key); } const value = search.toString(); return value ? `/loja/clientes?${value}` : "/loja/clientes"; };

  const segments = [
    { key: "", label: "Todos os clientes" }, { key: "recorrentes", label: "Recorrentes" },
    { key: "atraso", label: "Com parcela em atraso" }, { key: "aniversario_hoje", label: "Aniversário hoje" },
    { key: "aniversario", label: "Aniversariantes do mês" }, { key: "lembretes", label: "Com lembrete" },
    { key: "inativos", label: "Sem compra há 6 meses" }, { key: "arquivados", label: "Arquivados" },
  ];
  const activeFilters = [
    ...(rawQuery ? [{ label: `Busca: ${rawQuery}`, href: link({ q: "" }) }] : []),
    ...(filter ? [{ label: segments.find((item) => item.key === filter)!.label, href: link({ filtro: "" }) }] : []),
    ...(bairro ? [{ label: `Bairro: ${bairro}`, href: link({ bairro: "" }) }] : []),
    ...(minSpentCents !== null ? [{ label: `Compras a partir de ${formatCents(minSpentCents)}`, href: link({ valor: "" }) }] : []),
  ];
  return <div className="page-content store-list-page">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Clientes</h1><p>Clientes cadastrados nesta loja, com o histórico de solicitações e compras.</p></div>
      <div className="inline-actions">{storeCan(membership, "vender") && <Link className="button-primary" href="/loja/clientes/novo">Cadastrar cliente</Link>}{canSell && <Link className="button-secondary" href="/loja/clientes/importar">Importar planilha</Link>}{canExport && <a className="button-secondary" href={`/loja/clientes/exportar${link({ pagina: "" }).replace("/loja/clientes", "")}`} title="Exporta com a busca e os filtros aplicados"><Download size={14} /> Exportar CSV</a>}</div></div>
    <section className="panel">
      <div className="panel-header"><div><h2>Cadastro de clientes</h2><p>Somente clientes desta loja, em ordem alfabética</p></div><span className="count-pill">{total}</span></div>
      <form method="get" className="search-form" role="search">
        <label className="store-filter-field" htmlFor="customer-search">Buscar cliente<input id="customer-search" name="q" type="search" autoComplete="off" maxLength={100} defaultValue={rawQuery} placeholder="Nome, CPF ou celular…" /></label>
        <label className="store-filter-field" htmlFor="customer-segment">Grupo de clientes<select id="customer-segment" name="filtro" defaultValue={filter}>{segments.map((item) => <option key={item.key} value={item.key}>{item.label}{item.key === "atraso" ? ` (${lateCount})` : ""}</option>)}</select></label>
        <button className="button-secondary" type="submit"><Search size={16} aria-hidden /> Buscar</button>
        <details className="w-full" open={Boolean(bairro || minSpentCents !== null)}><summary className="disclosure-button">Filtros de localização e compras</summary><div className="store-filter-grid">
          <label className="store-filter-field" htmlFor="customer-neighborhood">Bairro<select id="customer-neighborhood" name="bairro" defaultValue={neighborhoods.find((name) => neighborhoodKey(name) === bairro) ?? ""}><option value="">Todos os bairros</option>{neighborhoods.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
          <label className="store-filter-field" htmlFor="customer-spent">Comprou a partir de (R$)<input id="customer-spent" name="valor" inputMode="decimal" autoComplete="off" defaultValue={params.valor ?? ""} placeholder="Ex.: 500,00" /></label>
          <button className="button-secondary" type="submit">Aplicar filtros</button>
        </div></details>
      </form>
      <StoreActiveFilters items={activeFilters} clearHref="/loja/clientes" />
      {filter === "lembretes" && <p className="status-explainer px-4">Clientes com lembrete aberto nas notas (“Lembrar em”). Abra o cliente e marque como feito depois do contato.</p>}
      {(birthday || params.filtro === "inativos") && <p className="status-explainer px-4">{birthday ? "Mande um parabéns com uma condição especial: o botão WhatsApp abre a mensagem pronta." : "Clientes que não pedem crédito há mais de 6 meses: chame para uma nova compra."}</p>}
      {actionStatesError && <ErrorNote retry>Não foi possível consultar as ações disponíveis para alguns cadastros.</ErrorNote>}
      {error && <ErrorNote retry>Não foi possível carregar os clientes. Tente novamente.</ErrorNote>}
      {!error && <StoreResultSummary page={page} count={rows.length} total={total} />}
      {!error && rows.length === 0 && <div className="empty-state"><p>{rawQuery || filter || bairro || minSpentCents !== null ? "Nenhum cliente corresponde aos filtros aplicados." : "Nenhum cliente cadastrado ainda."}</p><div className="inline-actions"><Link href="/loja/clientes" className="button-secondary">Limpar filtros</Link>{canSell && <Link href="/loja/clientes/novo" className="button-primary">Cadastrar cliente</Link>}</div></div>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table store-cards min-w-[720px]">
        <thead><tr><th>Cliente</th><th>Contato</th><th>Propostas</th><th>Última proposta</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{rows.map((customer) => {
          const phone = storeContactPhone(customer.phone);
          const info = customer.last_status ? { status: customer.last_status, created_at: customer.last_at!, count: customer.application_count } : null;
          const customerActions = <>              {canSell && !actionStatesError && archivedById.get(customer.id) === false && <Link className="button-secondary" href={`/loja/solicitacoes/nova?cliente=${customer.id}`}><FilePlus2 size={15} aria-hidden /> Nova solicitação</Link>}
              {phone && <><a href={`https://wa.me/${phone}?text=${encodeURIComponent(birthday ? `Feliz aniversário, ${customer.full_name.split(" ")[0]}! Aqui é da ${storeName}. Venha conhecer as novidades da loja.` : `Olá, ${customer.full_name.split(" ")[0]}! Aqui é da ${storeName}. Podemos ajudar?`)}`} target="_blank" rel="noreferrer" className="button-secondary">WhatsApp</a><a className="button-secondary" href={`tel:+${phone}`}>Ligar</a></>}</>;
          return <tr key={customer.id}>
            <td><Link href={`/loja/clientes/${customer.id}`} className="row-title">{customer.full_name}</Link><small>CPF {hideCpf(customer.cpf)}{Number(customer.spent_cents) ? ` · comprou ${formatCents(Number(customer.spent_cents))}` : ""}{customer.purchase_count >= 2 && <span className="priority-tag !bg-[var(--good-soft)] !text-[var(--good)]">Recorrente · {customer.purchase_count} compras</span>}{customer.is_late && <span className="priority-tag !bg-[var(--bad-soft)] !text-[var(--bad)]">Parcela em atraso</span>}</small></td>
            <td data-label="Contato">{hidePhone(customer.phone)}<small>{[customer.neighborhood, customer.city].filter(Boolean).join(" · ")}</small></td>
            <td data-label="Propostas">{customer.application_count}</td>
            <td data-label="Última proposta">{info ? <><ApplicationStatus status={info.status} store /><small>{formatDateTime(info.created_at)}</small></> : <span className="text-muted">—</span>}</td>
            <td className="text-right"><div className="inline-actions"><Link href={`/loja/clientes/${customer.id}`} className="button-secondary">Ver cliente</Link>
              {canSell && !actionStatesError && archivedById.has(customer.id)
                ? <CustomerManagementMenu id={customer.id} archived={archivedById.get(customer.id)!}>{customerActions}</CustomerManagementMenu>
                : phone && <ActionMenu title={`Contato de ${customer.full_name}`}>{customerActions}</ActionMenu>}
            </div></td>
          </tr>;
        })}</tbody>
      </table></div>}
      {pages > 1 && <nav className="audit-pager" aria-label="Páginas">{page > 1 ? <Link className="button-secondary" href={link({ pagina: String(page - 1) })}>Anterior</Link> : <span />}<span>Página {page} de {pages}</span>{page < pages ? <Link className="button-secondary" href={link({ pagina: String(page + 1) })}>Próxima</Link> : <span />}</nav>}
    </section>
  </div>;
}
