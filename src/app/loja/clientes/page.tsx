import { searchTerm } from "@/lib/security/document-ref.mjs";
import { SearchForm } from "@/components/search-form";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeContactPhone, storeListPage } from "@/lib/store/list-filters";
import { CustomerManagementMenu } from "@/components/customer-management-menu";
import Link from "next/link";
import { Cake, Download, FilePlus2, FileUp, Gift, MessageCircle, Phone, Search, UserPlus } from "lucide-react";
import { EmptyGuide } from "@/components/store/empty-guide";
import "./clientes.css";
import { LiveSearchInput } from "./live-search";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { StoreApplicationStatus } from "@/components/store/store-status";
import { CUSTOMER_TEMPLATE } from "./importar/csv-model";
import { ListPagination } from "@/components/list-pagination";
import { ActionMenu } from "@/components/action-menu";
import { PullRefresh } from "@/components/store/pull-refresh";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { hideCpf, hidePhone } from "@/lib/ui/masks";
import { normalizeCustomerTag } from "@/lib/store/customer-tags";
import { StoreSavedFilters } from "@/components/store/saved-filters";
import { StoreToast } from "@/components/store/store-toast";


export default async function StoreCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; pagina?: string; filtro?: string; bairro?: string; valor?: string; etiqueta?: string; visao?: string; ref?: string }> }) {
  const { client, storeId, storeName, membership, user } = await requireStore();
  const canSell = storeCan(membership, "vender");
  const canManage = canSell && storeCan(membership, "clientes");
  const canExport = canManage && storeCan(membership, "financeiro");
  const params = await searchParams;
  const { term: rawQuery, ref } = searchTerm(params);

  // Filters and paging run in the database (the caller's row-level security applies), so every customer is reachable.
  const neighborhoodKey = (value: string | null) => (value ?? "").trim().toLocaleLowerCase("pt-BR");
  const bairro = neighborhoodKey(params.bairro ?? "").slice(0, 100);
  const minSpentCents = /^\d{1,9}([.,]\d{1,2})?$/.test(params.valor ?? "") ? Math.round(Number(params.valor!.replace(",", ".")) * 100) : null;
  const filter = ["atraso", "recorrentes", "aniversario", "aniversario_hoje", "inativos", "lembretes", "arquivados"].includes(params.filtro ?? "") ? params.filtro! : "";
  const birthday = filter === "aniversario" || filter === "aniversario_hoje";
  const PAGE = 50;
  type CustomerRow = { id: string; full_name: string; cpf: string; phone: string; neighborhood: string | null; city: string | null; created_at: string; birth_date: string | null; purchase_count: number; spent_cents: number; is_late: boolean; last_status: string | null; last_at: string | null; application_count: number; total_count: number };
  const tag = normalizeCustomerTag(params.etiqueta ?? "") ?? "";
  const listArgs = { p_store_id: storeId, p_query: rawQuery, p_neighborhood: bairro, p_min_spent_cents: minSpentCents, p_tag: tag };
  const requestedPage = storeListPage(params.pagina);
  const [initial, { data: lateList }, { data: hoods }, { data: tagRows }, { data: savedViews, error: savedViewsError }] = await Promise.all([
    client.rpc("store_customer_list", { ...listArgs, p_filter: filter, p_page: requestedPage, p_page_size: PAGE }),
    client.rpc("store_customer_list", { ...listArgs, p_filter: "atraso", p_page: 1, p_page_size: 1 }),
    client.rpc("store_customer_neighborhoods", { p_store_id: storeId }),
    // shortcut: tag chips come from the first 2,000 tagged customers; move to a distinct-tags RPC if a store passes that.
    client.from("store_customer_tags").select("tags").eq("store_id", storeId).limit(2000),
    client.from("store_saved_filters").select("id, name, query").eq("user_id", user.id).eq("store_id", storeId).eq("scope", "clientes").order("created_at", { ascending: false }).limit(12),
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
  const link = (extra: Record<string, string>) => { const search = new URLSearchParams(); if (ref) search.set("ref", ref); else if (rawQuery) search.set("q", rawQuery); if (params.filtro) search.set("filtro", params.filtro); if (bairro) search.set("bairro", params.bairro!); if (minSpentCents !== null) search.set("valor", params.valor!); if (tag) search.set("etiqueta", tag); for (const [key, value] of Object.entries(extra)) { if (value) search.set(key, value); else search.delete(key); } const value = search.toString(); return value ? `/loja/clientes?${value}` : "/loja/clientes"; };

  const segments = [
    { key: "", label: "Todos os clientes" }, { key: "recorrentes", label: "Recorrentes" },
    { key: "atraso", label: "Com parcela em atraso" }, { key: "aniversario_hoje", label: "Aniversário hoje" },
    { key: "aniversario", label: "Aniversariantes do mês" }, { key: "lembretes", label: "Com lembrete" },
    { key: "inativos", label: "Sem compra há 6 meses" }, { key: "arquivados", label: "Arquivados" },
  ];
  const activeFilters = [
    ...(rawQuery ? [{ label: `Busca: ${rawQuery}`, href: link({ q: "", ref: "" }) }] : []),
    ...(filter ? [{ label: segments.find((item) => item.key === filter)!.label, href: link({ filtro: "" }) }] : []),
    ...(bairro ? [{ label: `Bairro: ${bairro}`, href: link({ bairro: "" }) }] : []),
    ...(minSpentCents !== null ? [{ label: `Compras a partir de ${formatCents(minSpentCents)}`, href: link({ valor: "" }) }] : []),
    ...(tag ? [{ label: `Etiqueta: ${tag}`, href: link({ etiqueta: "" }) }] : []),
  ];
  const storeTags = [...new Set([...((tagRows ?? []) as { tags: string[] }[]).flatMap((row) => row.tags), ...(tag ? [tag] : [])])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const filtered = Boolean(rawQuery || filter || bairro || minSpentCents !== null || tag);
  /** Avatar tone by situation: late (red), bought before (ink), no purchase yet (grey). */
  const situation = (customer: CustomerRow) => customer.is_late ? { key: "late", label: "parcela em atraso" } : Number(customer.purchase_count) > 0 ? { key: "ok", label: "em dia" } : { key: "new", label: "sem compras" };
  const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <div className="page-content store-list-page ob-page cl-page">
    <StoreToast message={params.visao === "salva" ? "Filtro salvo." : params.visao === "removida" ? "Filtro removido." : null} />
    <header className="ob-hello om-rise"><div><p>Vendas · Carteira</p><h1>Clientes</h1><p className="cl-sub">Quem compra na {storeName}: contato, compras, atraso e o próximo pedido a um toque.</p></div>
      <div className="ob-acts">{canManage && <Link className="ob-btn" href="/loja/clientes/importar">Importar planilha</Link>}{(canExport || canManage) && <ActionMenu label="Exportar" title="Exportar clientes">{canExport && <a className="button-secondary" href={`/loja/clientes/exportar${link({ pagina: "" }).replace("/loja/clientes", "")}`}><Download size={16} aria-hidden /> Planilha CSV (com a busca e os filtros aplicados)</a>}{canManage && <a className="button-secondary" href={CUSTOMER_TEMPLATE} download="modelo-clientes.csv"><Download size={16} aria-hidden /> Modelo vazio para importar</a>}</ActionMenu>}{canSell && <Link className="ob-btn is-dark" href="/loja/clientes/novo"><span className="ob-btn-icon"><UserPlus size={14} aria-hidden /></span> Cadastrar cliente</Link>}</div></header>
    <PullRefresh />
    <div className="cl-layout">
    <aside className="cl-rail om-stagger" aria-label="Resumo e grupos">
      <section className="ob-card ob-dark"><div className="ob-head"><h2>{filter ? segments.find((item) => item.key === filter)!.label : "Clientes da loja"}</h2></div><div className="ob-kpi"><div><strong className="ob-big">{error ? "—" : <CountUp value={total} />}</strong><small>{rawQuery || bairro || minSpentCents !== null || tag ? "no resultado da busca" : "cadastrados nesta loja"}</small></div></div></section>
      <Link className="ob-card om-lift" href={link({ filtro: "atraso", pagina: "" })}><div className="ob-head"><h2>Com parcela em atraso</h2></div><div className="ob-kpi"><div><strong className={`ob-big${lateCount > 0 ? " cl-bad" : ""}`}><CountUp value={lateCount} /></strong><small>{lateCount > 0 ? "vale um contato hoje" : "ninguém em atraso"}</small></div></div></Link>
      <Link className="ob-card om-lift" href={link({ filtro: "aniversario_hoje", pagina: "" })}><div className="ob-head"><h2>Aniversário hoje</h2><span className="ob-arrow" aria-hidden><Cake size={15} /></span></div><p className="ob-quiet">Abra a lista e mande um parabéns pelo WhatsApp, com mensagem pronta.</p></Link>
      <nav className="ob-card cl-groups" aria-label="Grupos de clientes"><h2>Grupos</h2><div className="ob-chips">{segments.map((item) => <Link key={item.key} href={link({ filtro: item.key, pagina: "" })} className="ob-chip" aria-current={filter === item.key ? "true" : undefined}>{item.label}{item.key === "atraso" && lateCount > 0 ? <b className="cl-bad">{lateCount}</b> : null}</Link>)}</div></nav>
      <nav className="ob-card cl-groups" aria-label="Etiquetas de clientes"><h2>Etiquetas</h2>{storeTags.length ? <div className="ob-chips">{storeTags.map((name) => <Link key={name} href={link({ etiqueta: tag === name ? "" : name, pagina: "" })} className="ob-chip" aria-current={tag === name ? "true" : undefined}>{name}</Link>)}</div> : <p className="ob-quiet">Abra a ficha de um cliente e adicione etiquetas (ex.: vip, indicação) para montar seus grupos.</p>}</nav>
    </aside>
    <section className="ob-card cl-panel om-rise" aria-label="Lista de clientes">
      <SearchForm to="/loja/clientes" className="cl-search" role="search">
        {filter && <input type="hidden" name="filtro" value={filter} />}
        {tag && <input type="hidden" name="etiqueta" value={tag} />}
        <label className="ob-search" htmlFor="customer-search"><Search size={16} aria-hidden /><span className="screen-reader-only">Buscar cliente</span><LiveSearchInput id="customer-search" name="q" type="search" autoComplete="off" maxLength={100} defaultValue={rawQuery} placeholder="Nome, CPF ou celular…" aria-describedby="customer-search-hint" /><span id="customer-search-hint" className="screen-reader-only">A lista atualiza enquanto você digita.</span><button className="ob-chip is-on" type="submit">Buscar</button></label>
        <details className="cl-more" open={Boolean(bairro || minSpentCents !== null)}><summary className="ob-chip">Bairro e valor das compras</summary><div className="store-filter-grid">
          <label className="store-filter-field" htmlFor="customer-neighborhood">Bairro<select id="customer-neighborhood" name="bairro" defaultValue={neighborhoods.find((name) => neighborhoodKey(name) === bairro) ?? ""}><option value="">Todos os bairros</option>{neighborhoods.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
          <label className="store-filter-field" htmlFor="customer-spent">Comprou a partir de (R$)<input id="customer-spent" name="valor" inputMode="decimal" autoComplete="off" defaultValue={params.valor ?? ""} placeholder="Ex.: 500,00" /></label>
          <button className="button-secondary" type="submit">Aplicar filtros</button>
        </div></details>
      </SearchForm>
      <StoreActiveFilters items={activeFilters} clearHref="/loja/clientes" />
      {params.visao === "erro" && <p className="form-error" role="alert">Não foi possível salvar ou remover o filtro. Use um nome curto e diferente dos outros (até 12 filtros).</p>}
      <StoreSavedFilters scope="clientes" current={link({ pagina: "", ref: "" }).split("?")[1] ?? ""} views={savedViews ?? []} failed={Boolean(savedViewsError)} />
      {filter === "lembretes" && <p className="status-explainer">Clientes com lembrete aberto nas notas (“Lembrar em”). Abra o cliente e marque como feito depois do contato.</p>}
      {(birthday || params.filtro === "inativos") && <p className="status-explainer">{birthday ? "Mande um parabéns com uma condição especial: o botão WhatsApp abre a mensagem pronta." : "Clientes que não pedem crédito há mais de 6 meses: chame para uma nova compra."}</p>}
      {actionStatesError && <ErrorNote retry>Não foi possível consultar as ações disponíveis para alguns cadastros.</ErrorNote>}
      {error && <ErrorNote retry>Não foi possível carregar os clientes. Tente novamente.</ErrorNote>}
      {!error && <StoreResultSummary page={page} count={rows.length} total={total} />}
      {!error && rows.length === 0 && (filtered
        ? <EmptyGuide title="Nenhum cliente neste filtro" text="A busca e os filtros não encontraram ninguém. Confira a grafia, use só o CPF ou volte para a lista completa." guide="lista-de-clientes"><Link href="/loja/clientes" className="ob-btn is-dark">Limpar filtros</Link></EmptyGuide>
        : <EmptyGuide title="Importe sua base de clientes" text="Traga a planilha que você já usa: cada cliente aparece nesta lista com compras, saldo, atraso e atalhos de WhatsApp e ligação." guide="cadastrar-cliente" steps={[
          { label: "Cadastre o primeiro cliente", hint: "Nome, CPF e celular bastam para começar", href: canSell ? "/loja/clientes/novo" : undefined },
          { label: "Traga a planilha que você já usa", hint: "Importe vários clientes de uma vez", href: canManage ? "/loja/clientes/importar" : undefined },
          { label: "Faça a primeira solicitação de crédito", hint: "A proposta e o carnê ficam ligados à ficha", href: canSell ? "/loja/solicitacoes/nova" : undefined },
        ]}>{canManage && <><Link className="ob-btn is-dark" href="/loja/clientes/importar"><span className="ob-btn-icon"><FileUp size={14} aria-hidden /></span> Importar planilha</Link><a className="ob-btn" href={CUSTOMER_TEMPLATE} download="modelo-clientes.csv"><Download size={15} aria-hidden /> Baixar modelo</a></>}</EmptyGuide>)}
      {birthday && rows.length > 0 && <section className="cl-party" aria-label="Aniversariantes">
        <span className="cl-party-icon" aria-hidden="true"><Gift size={20} /></span>
        <div><h2>{filter === "aniversario_hoje" ? "Aniversário hoje" : "Aniversariantes do mês"}: {total} cliente(s)</h2><p className="ob-quiet">Um parabéns com uma condição especial traz o cliente de volta. Cada linha tem a mensagem pronta no botão “Mandar mensagem”.</p></div>
      </section>}
      {rows.length > 0 && <ul className="cl-list om-stagger">{rows.map((customer) => {
        const phone = storeContactPhone(customer.phone);
        const info = customer.last_status ? { status: customer.last_status, created_at: customer.last_at!, count: customer.application_count } : null;
        const wa = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(birthday ? `Feliz aniversário, ${customer.full_name.split(" ")[0]}! Aqui é da ${storeName}. Venha conhecer as novidades da loja.` : `Olá, ${customer.full_name.split(" ")[0]}! Aqui é da ${storeName}. Podemos ajudar?`)}` : null;
        const canRequest = canSell && !actionStatesError && archivedById.get(customer.id) === false;
        const customerActions = canRequest && <Link className="button-secondary" href={`/loja/solicitacoes/nova?cliente=${customer.id}`}><FilePlus2 size={15} aria-hidden /> Nova solicitação</Link>;
        const state = situation(customer);
        return <li key={customer.id} className={`cl-row${birthday ? " is-birthday" : ""}`}>
          <span className={`cl-avatar is-${state.key}`} title={`Situação: ${state.label}`} aria-hidden>{initials(customer.full_name)}</span>
          <div className="cl-main">
            <Link href={`/loja/clientes/${customer.id}`} className="row-title">{customer.full_name}</Link>
            <small>CPF {hideCpf(customer.cpf)} · {hidePhone(customer.phone)}{[customer.neighborhood, customer.city].filter(Boolean).length ? ` · ${[customer.neighborhood, customer.city].filter(Boolean).join(" · ")}` : ""}</small>
            <span className="cl-tags">
              {customer.purchase_count >= 2 && <span className="priority-tag !bg-[var(--good-soft)] !text-[var(--good)]">Recorrente · {customer.purchase_count} compras</span>}
              {customer.is_late && <span className="priority-tag !bg-[var(--bad-soft)] !text-[var(--bad)]">Parcela em atraso</span>}
              {info ? <><StoreApplicationStatus status={info.status} /><small>{formatDateTime(info.created_at)} · {info.count} proposta(s)</small></> : <small>Sem proposta ainda</small>}
            </span>
          </div>
          <strong className="cl-spent">{Number(customer.spent_cents) ? formatCents(Number(customer.spent_cents)) : "—"}<small>comprou</small></strong>
          <div className="cl-actions">
            {wa && <>{birthday ? <a href={wa} target="_blank" rel="noreferrer" className="ob-chip cl-party-btn" aria-label={`Mandar mensagem de aniversário para ${customer.full_name} no WhatsApp`}><Cake size={14} aria-hidden /> Mandar mensagem</a> : <a href={wa} target="_blank" rel="noreferrer" className="icon-action" aria-label={`WhatsApp de ${customer.full_name}`} title="WhatsApp"><MessageCircle size={17} aria-hidden /></a>}<a className="icon-action" href={`tel:+${phone}`} aria-label={`Ligar para ${customer.full_name}`} title="Ligar"><Phone size={17} aria-hidden /></a></>}
            {canRequest && <Link className="ob-chip is-on" href={`/loja/solicitacoes/nova?cliente=${customer.id}`}><FilePlus2 size={14} aria-hidden /> Nova solicitação</Link>}
            {canManage && !actionStatesError && archivedById.has(customer.id) && <CustomerManagementMenu id={customer.id} archived={archivedById.get(customer.id)!}>{customerActions}</CustomerManagementMenu>}
          </div>
        </li>;
      })}</ul>}
      <ListPagination page={page} count={total} pageSize={PAGE} href={(n) => link({ pagina: String(n) })} />
    </section>
    </div>
  </div>;
}
