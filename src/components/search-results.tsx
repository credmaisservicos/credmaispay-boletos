import { cpfHref } from "@/lib/security/document-ref.mjs";
import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { SearchForm } from "@/components/search-form";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PageHeader } from "@/components/chronicle/page-header";
import { Search } from "lucide-react";
import { ApplicationStatus, ErrorNote } from "@/components/ui";
import { DataTable } from "@/components/ui/data-table";
import { selectByIds } from "@/lib/queries/batch";
import { COMMERCE_LABELS, searchCommerce, type CommerceKind } from "@/lib/queries/search-commerce";
import { CommerceSearchHits } from "@/components/commerce-search-hits";
import { formatCents, formatCpf, formatDateTime } from "@/lib/ui/labels";

type Customer = { id: string; store_id: string; full_name: string; cpf: string; phone: string };
type Application = { id: string; store_id: string; customer_id: string; protocol: string; status: string; proposed_sale_amount_cents: number; created_at: string };

/** Global search for either panel; RLS limits a store to its own rows. */
export async function SearchResults({ client, area, query, allowed = { sales: true, payouts: true, customers: true } }: { client: SupabaseClient; area: "operator" | "store"; query: string; allowed?: { sales: boolean; payouts: boolean; customers: boolean } }) {
  const q = queryText(query);
  const digits = q.replace(/\D/g, "");
  const prefix = area === "operator" ? "/operador" : "/loja";
  const term = q.replace(/[%_,()]/g, " ").trim();
  let customers: Customer[] = [], applications: Application[] = [], stores: { id: string; name: string; slug: string }[] = [];
  let lookupError = false;
  if (term.length >= 2) {
    const customerFilter = digits.length >= 3 ? `full_name.ilike.%${term}%,cpf.like.%${digits}%,phone.like.%${digits}%` : `full_name.ilike.%${term}%`;
    const [{ data: c, error: customerError }, { data: a, error: applicationError }, { data: s, error: storeError }] = await Promise.all([
      allowed.customers ? client.from("customers").select("id, store_id, full_name, cpf, phone").or(customerFilter).order("full_name").limit(30) : { data: [], error: null },
      allowed.sales ? client.from("applications").select("id, store_id, customer_id, protocol, status, proposed_sale_amount_cents, created_at").ilike("protocol", `%${term}%`).order("created_at", { ascending: false }).limit(20) : { data: [], error: null },
      area === "operator" ? client.from("stores").select("id, name, slug").or(`name.ilike.%${term}%,slug.ilike.%${term}%`).order("name").limit(10) : Promise.resolve({ data: [], error: null }),
    ]);
    customers = (c ?? []) as Customer[]; applications = (a ?? []) as Application[]; stores = (s ?? []) as typeof stores;
    lookupError = Boolean(customerError || applicationError || storeError);
  }
  const { data: customerApps, error: customerAppsError } = allowed.sales ? await selectByIds<Application>(client, "applications", "id, store_id, customer_id, protocol, status, proposed_sale_amount_cents, created_at", customers.map((row) => row.id), "customer_id") : { data: [], error: null };
  const all = [...applications, ...customerApps.filter((row) => !applications.some((item) => item.id === row.id))];
  const { data: names, error: namesError } = await selectByIds<{ id: string; full_name: string }>(client, "customers", "id, full_name", all.map((row) => row.customer_id));
  const { data: storeRows, error: storeRowsError } = area === "operator" ? await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", [...all.map((row) => row.store_id), ...customers.map((row) => row.store_id)]) : { data: [], error: null };
  lookupError ||= Boolean(customerAppsError || namesError || storeRowsError);
  const customerName = new Map(names.map((row) => [row.id, row.full_name]));
  const storeName = new Map(storeRows.map((row) => [row.id, row.name]));
  const financial = term.length >= 2 ? await searchCommerce(client, q, all.map((item) => ({ ...item, customerName: customerName.get(item.customer_id) })), area, allowed) : null;
  lookupError ||= Boolean(financial?.error);
  const commerceKinds = Object.keys(COMMERCE_LABELS) as CommerceKind[];
  const total = customers.length + all.length + stores.length + commerceKinds.reduce((sum, kind) => sum + (financial?.[kind].length ?? 0), 0);


  const title = q ? `Resultados para “${q}”` : "Buscar";
  const description = "Use nome, CPF, telefone, protocolo ou referência do boleto.";
  if (area === "store") {
    return <>
      <PageHeader title={title} description={description} />
      <SearchForm role="search" className="ls-search-controls" to={`${prefix}/busca`}>
        <label className="screen-reader-only" htmlFor="search-page">Buscar no painel</label>
        <input id="search-page" name="q" type="search" defaultValue={q} minLength={2} maxLength={100} required />
        <button className="chronicle-button" data-primary type="submit"><Search size={16} aria-hidden /> Buscar</button>
      </SearchForm>
      {lookupError && <ErrorNote retry>Alguns resultados não puderam ser carregados. Tente novamente.</ErrorNote>}
      {!lookupError && total === 0 && <section className="chronicle-widget"><h2>Nenhum registro encontrado</h2><p>Confira a grafia ou busque por parte do nome, CPF ou protocolo.</p></section>}
      <div className="ls-search-groups">
        {all.length > 0 && <section className="chronicle-widget ls-search-applications">
          <div className="chronicle-widget-header"><div><h2>Solicitações</h2><p>Pelo protocolo ou pelo cliente encontrado</p></div><span>{all.length}</span></div>
          <DataTable caption="Solicitações encontradas" className="data-table" scrollClassName="ls-search-table"><thead><tr><th>Cliente e protocolo</th><th>Valor</th><th>Status</th><th>Criada em</th></tr></thead>
            <tbody>{all.slice(0, 50).map(row => <tr key={row.id}>
              <td><Link className="row-title" href={`${prefix}/solicitacoes/${row.id}`}>{customerName.get(row.customer_id) ?? "Cliente"}</Link><small>{row.protocol}</small></td>
              <td>{formatCents(Number(row.proposed_sale_amount_cents))}</td><td><ApplicationStatus status={row.status} store /></td><td>{formatDateTime(row.created_at)}</td>
            </tr>)}</tbody></DataTable>
        </section>}
        {customers.length > 0 && <section className="chronicle-widget ls-search-guides">
          <div className="chronicle-widget-header"><h2>Clientes</h2><span>{customers.length}</span></div>
          <ul>{customers.map(row => <li key={row.id}><Link href={`${prefix}/clientes/${row.id}`}>
            <span><strong>{row.full_name}</strong><small>{formatCpf(row.cpf)} · {row.phone}</small></span><span>Abrir</span>
          </Link></li>)}</ul>
        </section>}
      </div>
      {financial && commerceKinds.some(kind => financial[kind].length > 0) && <div className="ls-search-financial">
        {commerceKinds.filter(kind => financial[kind].length > 0).map(kind => <CommerceSearchHits key={kind} kind={kind} hits={financial[kind]} />)}
      </div>}
    </>;
  }

  return <div className="page-content">
    <div className="page-heading"><div><h1>{title}</h1><p>{description}</p></div></div>
    <SearchForm role="search" className="search-form !px-0" to={`${prefix}/busca`}>
      <label className="screen-reader-only" htmlFor="search-page">Buscar</label>
      <input id="search-page" name="q" type="search" defaultValue={q} minLength={2} maxLength={100} />
      <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
      {area === "operator" && digits.length === 11 && <Link className="button-secondary" href={cpfHref(digits)}>Visão completa do CPF</Link>}
    </SearchForm>
    {lookupError && <ErrorNote retry>Alguns resultados não puderam ser carregados. Confira a conexão e tente novamente; a busca pode estar incompleta.</ErrorNote>}
    {!lookupError && q.length >= 2 && total === 0 && <p className="empty-state">Nada encontrado. Confira a grafia ou busque por parte do nome, CPF ou protocolo.</p>}
    <div className="detail-main">
      <section className="panel">
        <div className="panel-header"><div><h2>Solicitações</h2><p>Pelo protocolo ou pelo cliente encontrado</p></div><span className="count-pill">{lookupError ? "—" : all.length}</span></div>
        {all.length === 0 ? !lookupError && <p className="empty-state">Nenhuma solicitação.</p> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[620px]">
          <thead><tr><th>Cliente / protocolo</th>{area === "operator" && <th>Loja</th>}<th>Valor</th><th>Status</th><th>Criada</th></tr></thead>
          <tbody>{all.slice(0, 50).map((row) => <tr key={row.id}>
            <td><Link className="row-title" href={`${prefix}/solicitacoes/${row.id}`}>{customerName.get(row.customer_id) ?? "Cliente"}</Link><small>{row.protocol}</small></td>
            {area === "operator" && <td>{storeName.get(row.store_id) ?? "—"}</td>}
            <td>{formatCents(Number(row.proposed_sale_amount_cents))}</td>
            <td><ApplicationStatus status={row.status} store={false} /></td>
            <td>{formatDateTime(row.created_at)}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      <aside className="side-stack">
        <section className="panel">
          <div className="panel-header"><div><h2>Clientes</h2></div><span className="count-pill">{lookupError ? "—" : customers.length}</span></div>
          <ul className="action-list">{customers.map((row) => <li key={row.id} className="action-item">
            <div className="min-w-0"><strong>{row.full_name}</strong><small>{formatCpf(row.cpf)} · {row.phone}{area === "operator" ? ` · ${storeName.get(row.store_id) ?? ""}` : ""}</small></div>
            <Link className="button-secondary shrink-0" href={area === "operator" ? cpfHref(row.cpf) : `/loja/clientes/${row.id}`}>Abrir</Link>
          </li>)}</ul>
          {!lookupError && customers.length === 0 && <p className="empty-state">Nenhum cliente.</p>}
        </section>
        {area === "operator" && <section className="panel">
          <div className="panel-header"><div><h2>Lojas</h2></div><span className="count-pill">{lookupError ? "—" : stores.length}</span></div>
          <ul className="action-list">{stores.map((row) => <li key={row.id} className="action-item"><div className="min-w-0"><strong>{row.name}</strong><small>{row.slug}</small></div><Link className="button-secondary shrink-0" href={`/operador/lojas/${row.id}`}>Abrir</Link></li>)}</ul>
          {!lookupError && stores.length === 0 && <p className="empty-state">Nenhuma loja.</p>}
        </section>}
      </aside>
    </div>
    {financial && commerceKinds.some((kind) => financial[kind].length > 0) && <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {commerceKinds.filter((kind) => financial[kind].length > 0).map((kind) => <CommerceSearchHits key={kind} kind={kind} hits={financial[kind]} />)}
    </div>}
  </div>;
}
