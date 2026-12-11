import { fullCpfExportHref } from "@/lib/auth/step-up-target";
import { sealQuery, searchTerm } from "@/lib/security/document-ref.mjs";
import { SearchForm } from "@/components/search-form";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeContactPhone, storeListPage } from "@/lib/store/list-filters";
import { CustomerManagementMenu } from "@/components/customer-management-menu";
import Link from "next/link";
import { Cake, ChevronRight, Download, FileUp, MessageCircle, Phone, UserPlus } from "lucide-react";
import { EmptyGuide } from "@/components/store/empty-guide";
import "./clientes.css";
import { LiveSearchInput } from "./live-search";
import { ErrorNote } from "@/components/ui";
import { StoreApplicationStatus } from "@/components/store/store-status";
import { CUSTOMER_TEMPLATE } from "./importar/csv-model";
import { ListPagination } from "@/components/list-pagination";
import { ActionMenu } from "@/components/action-menu";
import { PullRefresh } from "@/components/store/pull-refresh";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { hideCpf, hidePhone } from "@/lib/ui/masks";
import { normalizeCustomerTag } from "@/lib/store/customer-tags";
import { StoreSavedFilters } from "@/components/store/saved-filters";
import { StoreToast } from "@/components/store/store-toast";
import { PreviewDrawer, PreviewRows } from "@/components/store/preview-drawer";


export default async function StoreCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; pagina?: string; filtro?: string; bairro?: string; valor?: string; etiqueta?: string; visao?: string; ref?: string; ver?: string }> }) {
  const { client, storeId, storeName, membership, user } = await requireStoreCan("clientes_ler");
  const canManage = storeCan(membership, "clientes_editar");
  const canExport = storeCan(membership, "clientes_exportar");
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
    // shortcut: tag options come from the first 2,000 tagged customers; move to a distinct-tags RPC if a store passes that.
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
  const selectedCustomer = rows.find((row) => row.id === params.ver) ?? null;
  const canCreateRequest = storeCan(membership, "propostas_criar");
  const { data: actionStates, error: actionStatesError } = rows.length && storeCan(membership, "propostas_criar")
    ? await client.from("customers").select("id, archived_at").in("id", rows.map((row) => row.id))
    : { data: [], error: null };
  const archivedById = new Map((actionStates ?? []).map((row) => [String(row.id), Boolean(row.archived_at)]));
  const total = Number(rows[0]?.total_count ?? 0);
  const lateCount = Number((lateList as CustomerRow[] | null)?.[0]?.total_count ?? 0);
  const neighborhoods = ((hoods ?? []) as { neighborhood: string }[]).map((row) => row.neighborhood);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(pages, actualPage);
  const previewPage = page > 1 ? String(page) : "";
  const link = (extra: Record<string, string>) => { const search = new URLSearchParams(); if (ref) search.set("ref", ref); else if (rawQuery) search.set("q", rawQuery); if (params.filtro) search.set("filtro", params.filtro); if (bairro) search.set("bairro", params.bairro!); if (minSpentCents !== null) search.set("valor", params.valor!); if (tag) search.set("etiqueta", tag); for (const [key, value] of Object.entries(extra)) { if (value) search.set(key, value); else search.delete(key); } const value = search.toString(); return value ? `/loja/clientes?${value}` : "/loja/clientes"; };

  const listQuery = link({ pagina: page > 1 ? String(page) : "" }).split("?")[1] ?? "";
  const returnQuery = sealQuery("/loja/clientes", listQuery) ?? listQuery;
  const detailSuffix = returnQuery ? `?voltar=${encodeURIComponent(returnQuery)}` : "";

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
  const exportHref = `/loja/clientes/exportar${link({ pagina: "" }).replace("/loja/clientes", "")}`;
  /** Avatar tone by situation: late (red), bought before (ink), no purchase yet (grey). */
  const situation = (customer: CustomerRow) => customer.is_late ? { key: "late", label: "parcela em atraso" } : Number(customer.purchase_count) > 0 ? { key: "ok", label: "em dia" } : { key: "new", label: "sem compras" };
  const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <div className="page-content store-list-page ob-page cl-page">
    <StoreToast message={params.visao === "salva" ? "Filtro salvo." : params.visao === "removida" ? "Filtro removido." : null} />
    <header className="ob-hello om-rise cl-heading">
      <div><span className="cl-eyebrow">Relacionamento</span><h1>Clientes</h1><p>Encontre cadastros, histórico de compras e contatos dos clientes.</p></div>
      <div className="ob-acts">
        {storeCan(membership, "propostas_unidade") && <Link className="ob-btn" href="/loja/clientes/cadastros">Cadastro de clientes</Link>}
        {canManage && <Link className="ob-btn is-dark" href="/loja/clientes/novo"><span className="ob-btn-icon"><UserPlus size={14} aria-hidden /></span> Cadastrar cliente</Link>}
        <ActionMenu label="Mais opções" title="Clientes">
          {canManage && <Link className="button-secondary" href="/loja/clientes/importar"><FileUp size={16} aria-hidden /> Importar planilha</Link>}
          {canExport && <><a className="button-secondary" href={exportHref}><Download size={16} aria-hidden /> Exportar CSV com os filtros aplicados</a><a className="button-secondary" href={fullCpfExportHref(exportHref)}>CSV com CPF completo</a></>}
          {canManage && <a className="button-secondary" href={CUSTOMER_TEMPLATE} download="modelo-clientes.csv"><Download size={16} aria-hidden /> Baixar modelo de importação</a>}
        </ActionMenu>
      </div>
    </header>
    <PullRefresh />
    <section className="ob-card cl-panel om-rise" aria-label="Lista de clientes">
      <SearchForm to="/loja/clientes" className="cl-search" role="search">
        <label className="text-sm font-semibold" htmlFor="customer-search">Buscar cliente</label>
        <LiveSearchInput id="customer-search" name="q" type="search" autoComplete="off" maxLength={100} defaultValue={rawQuery} placeholder="Nome, CPF ou celular…" />
        <details className="cl-more" open={Boolean(filter || tag || bairro || minSpentCents !== null)}><summary className="ob-chip">Filtros da lista</summary>
          <div className="store-filter-grid">
          <label className="store-filter-field" htmlFor="store-customer-segment">Grupo
            <select key={filter} id="store-customer-segment" name="filtro" defaultValue={filter}>{segments.map((item) => <option key={item.key} value={item.key}>{item.label}{item.key === "atraso" && lateCount > 0 ? " (" + lateCount + ")" : ""}</option>)}</select>
          </label>
          {storeTags.length > 0 && <label className="store-filter-field" htmlFor="store-customer-tag">Etiqueta
            <select key={tag} id="store-customer-tag" name="etiqueta" defaultValue={tag}><option value="">Todas as etiquetas</option>{storeTags.map((name) => <option key={name} value={name}>{name}</option>)}</select>
          </label>}
          <label className="store-filter-field" htmlFor="customer-neighborhood">Bairro<select id="customer-neighborhood" name="bairro" defaultValue={neighborhoods.find((name) => neighborhoodKey(name) === bairro) ?? ""}><option value="">Todos os bairros</option>{neighborhoods.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
          <label className="store-filter-field" htmlFor="customer-spent">Comprou a partir de (R$)<input id="customer-spent" name="valor" inputMode="decimal" autoComplete="off" defaultValue={params.valor ?? ""} placeholder="Ex.: 500,00" /></label>
          <button className="button-secondary" type="submit">Aplicar filtros</button>
        </div></details>
      </SearchForm>
      <StoreActiveFilters items={activeFilters} clearHref="/loja/clientes" />
      {params.visao === "erro" && <p className="form-error" role="alert">Não foi possível salvar ou remover o filtro. Use um nome curto e diferente dos outros (até 12 filtros).</p>}
      <StoreSavedFilters scope="clientes" current={link({ pagina: "", ref: "" }).split("?")[1] ?? ""} views={savedViews ?? []} failed={Boolean(savedViewsError)} />
      {filter === "lembretes" && <p className="status-explainer">Clientes com lembrete aberto nas notas (“Lembrar em”). Abra o cliente e marque como feito depois do contato.</p>}
      {!error && rows.length > 0 && (birthday || filter === "inativos") && <p className="status-explainer">{birthday ? "Abra o WhatsApp para conferir a mensagem de aniversário antes de enviar." : "Estes clientes estão há mais de 6 meses sem pedir crédito na loja."}</p>}
      {actionStatesError && <ErrorNote retry>Não foi possível consultar as ações disponíveis para alguns cadastros.</ErrorNote>}
      {error && <ErrorNote retry>Não foi possível carregar os clientes. Tente novamente.</ErrorNote>}
      {!error && <StoreResultSummary page={page} count={rows.length} total={total} />}
      {!error && rows.length === 0 && (filtered
        ? <EmptyGuide title="Nenhum cliente encontrado" text="Confira o nome ou CPF. Para voltar à lista completa, limpe os filtros acima." guide="lista-de-clientes" />
        : <EmptyGuide title="A loja ainda não tem clientes" text={canManage ? "Cadastre um cliente ou use Mais opções para importar vários de uma planilha." : "Os cadastros feitos pela equipe da loja aparecem aqui."} guide="cadastrar-cliente">
        </EmptyGuide>)}
      {rows.length > 0 && <PreviewRows><ul className="cl-list om-stagger">{rows.map((customer) => {
        const phone = storeContactPhone(customer.phone);
        const info = customer.last_status ? { status: customer.last_status, created_at: customer.last_at!, count: customer.application_count } : null;
        const wa = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(birthday ? `Feliz aniversário, ${customer.full_name.split(" ")[0]}! Aqui é da ${storeName}. Venha conhecer as novidades da loja.` : `Olá, ${customer.full_name.split(" ")[0]}! Aqui é da ${storeName}. Podemos ajudar?`)}` : null;
        const state = situation(customer);
        return <li key={customer.id} className={`cl-row${birthday ? " is-birthday" : ""}`} data-preview-row data-preview={link({ ver: customer.id, pagina: previewPage })}>
          <span className={`cl-avatar is-${state.key}`} title={`Situação: ${state.label}`} aria-hidden>{initials(customer.full_name)}</span>
          <div className="cl-main">
            <Link href={link({ ver: customer.id, pagina: previewPage })} className="row-title cl-open" data-preview-id={customer.id}>{customer.full_name}<ChevronRight size={16} aria-hidden /></Link>
            <small>CPF {hideCpf(customer.cpf)} · {hidePhone(customer.phone)}{[customer.neighborhood, customer.city].filter(Boolean).length ? ` · ${[customer.neighborhood, customer.city].filter(Boolean).join(" · ")}` : ""}</small>
            <span className="cl-tags">
              {customer.purchase_count >= 2 && <span className="priority-tag !bg-[var(--good-soft)] !text-[var(--good)]">Recorrente · {customer.purchase_count} compras</span>}
              {customer.is_late && <span className="priority-tag !bg-[var(--bad-soft)] !text-[var(--bad)]">Parcela em atraso</span>}
              {info ? <><StoreApplicationStatus status={info.status} /><small>{formatDateTime(info.created_at)} · {info.count} proposta(s)</small></> : <small>Sem proposta ainda</small>}
            </span>
          </div>
          <strong className="cl-spent">{Number(customer.spent_cents) ? formatCents(Number(customer.spent_cents)) : "—"}<small>comprou</small></strong>
          <div className="cl-actions">
            {wa && <>{birthday ? <a href={wa} target="_blank" rel="noreferrer" className="ob-chip" aria-label={`Mandar mensagem de aniversário para ${customer.full_name} no WhatsApp`}><Cake size={14} aria-hidden /> Mandar mensagem</a> : <a href={wa} target="_blank" rel="noreferrer" className="icon-action" aria-label={`WhatsApp de ${customer.full_name}`} title="WhatsApp"><MessageCircle size={17} aria-hidden /></a>}<a className="icon-action" href={`tel:+${phone}`} aria-label={`Ligar para ${customer.full_name}`} title="Ligar"><Phone size={17} aria-hidden /></a></>}
            {canManage && !actionStatesError && archivedById.has(customer.id) && <CustomerManagementMenu id={customer.id} archived={archivedById.get(customer.id)!} />}
          </div>
        </li>;
      })}</ul></PreviewRows>}
      <ListPagination page={page} count={total} pageSize={PAGE} href={(n) => link({ pagina: String(n) })} />
    </section>
    {selectedCustomer && <PreviewDrawer id={selectedCustomer.id} title={selectedCustomer.full_name} closeHref={link({ ver: "", pagina: previewPage })}>
      <div className="cl-preview-person">
        <span className={`cl-avatar is-${situation(selectedCustomer).key}`} aria-hidden>{initials(selectedCustomer.full_name)}</span>
        <div><strong>{selectedCustomer.full_name}</strong><span className={`cl-preview-state${selectedCustomer.is_late ? " is-late" : ""}`}>{selectedCustomer.is_late ? "Parcela em atraso" : Number(selectedCustomer.purchase_count) ? "Cliente recorrente" : "Sem compras registradas"}</span></div>
      </div>
      <dl className="cl-preview-contact">
        <div><dt>CPF</dt><dd>{hideCpf(selectedCustomer.cpf)}</dd></div>
        <div><dt>Telefone</dt><dd>{hidePhone(selectedCustomer.phone) || "Não informado"}</dd></div>
        {([selectedCustomer.neighborhood, selectedCustomer.city].filter(Boolean).length > 0) && <div><dt>Localidade</dt><dd>{[selectedCustomer.neighborhood, selectedCustomer.city].filter(Boolean).join(" · ")}</dd></div>}
      </dl>
      <section className="cl-preview-account" aria-label="Resumo de compras">
        <div><span>Total comprado</span><strong>{Number(selectedCustomer.spent_cents) ? formatCents(Number(selectedCustomer.spent_cents)) : "—"}</strong></div>
        <div><span>Compras</span><strong>{Number(selectedCustomer.purchase_count)}</strong></div>
      </section>
      <section className="cl-preview-activity" aria-label="Última atividade">
        <h3>Relacionamento com a loja</h3>
        {selectedCustomer.last_status && selectedCustomer.last_at ? <div><StoreApplicationStatus status={selectedCustomer.last_status} /><p>{formatDateTime(selectedCustomer.last_at)} · {selectedCustomer.application_count} proposta(s)</p></div>
          : <p>Este cliente ainda não tem solicitações de crédito.</p>}
      </section>
      <div className="lv-drawer-acts cl-preview-actions">
        <Link className="ob-btn" href={`/loja/clientes/${selectedCustomer.id}${detailSuffix}`}>Abrir ficha completa</Link>
        {canCreateRequest && <Link className="ob-btn is-dark" href={`/loja/solicitacoes/nova?cliente=${encodeURIComponent(selectedCustomer.id)}`}>Nova solicitação</Link>}
        {storeContactPhone(selectedCustomer.phone) && <a className="ob-btn" href={`https://wa.me/${storeContactPhone(selectedCustomer.phone)}`} target="_blank" rel="noreferrer">WhatsApp</a>}
      </div>
    </PreviewDrawer>}
  </div>;
}
