import { cpfHref } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { SearchForm } from "@/components/search-form";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Search } from "lucide-react";
import { ApplicationStatus, ErrorNote } from "@/components/ui";
import { selectByIds } from "@/lib/queries/batch";
import { COMMERCE_LABELS, searchCommerce, type CommerceKind } from "@/lib/queries/search-commerce";
import { CommerceSearchHits } from "@/components/commerce-search-hits";
import { searchType, type SearchType } from "@/lib/operator/system-module";
import { queryText } from "@/lib/ui/search-params.mjs";
import { formatCents, formatCpf, formatDateTime } from "@/lib/ui/labels";
import { SearchKeys } from "./search-keys";
import "./busca.css";

type Customer = { id: string; store_id: string; full_name: string; cpf: string; phone: string };
type Application = { id: string; store_id: string; customer_id: string; protocol: string; status: string; proposed_sale_amount_cents: number; created_at: string };

const TYPE_LABELS: Record<SearchType, string> = { clientes: "Clientes", solicitacoes: "Solicitações", lojas: "Lojas", ...COMMERCE_LABELS };

/** Operator global search: results grouped by type, a filter per type and keyboard walk-through. RLS still applies. */
export async function OperatorSearchResults({ client, canReadCpf, query, sealedRef = "", type: typeParam }: { client: SupabaseClient; canReadCpf: boolean; query: string; sealedRef?: string; type?: string }) {
  const q = queryText(query);
  const displayQuery = canReadCpf || !sealedRef ? q : "";
  const searchFields = canReadCpf ? "Nome, CPF, telefone, protocolo ou referência do boleto" : "Nome, telefone, protocolo ou referência do boleto";
  const only = searchType(typeParam);
  const digits = q.replace(/\D/g, "");
  const term = q.replace(/[%_,()]/g, " ").trim();
  let customers: Customer[] = [], applications: Application[] = [], stores: { id: string; name: string; slug: string }[] = [];
  let lookupError = false;
  if (term.length >= 2) {
    const [{ data: c, error: customerError }, { data: a, error: applicationError }, { data: s, error: storeError }] = await Promise.all([
      client.rpc("operator_search_customers", { p_search: term }),
      client.from("applications").select("id, store_id, customer_id, protocol, status, proposed_sale_amount_cents, created_at").ilike("protocol", `%${term}%`).order("created_at", { ascending: false }).limit(20),
      client.from("stores").select("id, name, slug").or(`name.ilike.%${term}%,slug.ilike.%${term}%`).order("name").limit(10),
    ]);
    customers = (c ?? []) as Customer[]; applications = (a ?? []) as Application[]; stores = (s ?? []) as typeof stores;
    lookupError = Boolean(customerError || applicationError || storeError);
  }
  const { data: customerApps, error: customerAppsError } = await selectByIds<Application>(client, "applications", "id, store_id, customer_id, protocol, status, proposed_sale_amount_cents, created_at", customers.map((row) => row.id), "customer_id");
  const all = [...applications, ...customerApps.filter((row) => !applications.some((item) => item.id === row.id))];
  const { data: names, error: namesError } = await selectByIds<{ id: string; full_name: string }>(client, "customers", "id, full_name", all.map((row) => row.customer_id));
  const { data: storeRows, error: storeRowsError } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", [...all.map((row) => row.store_id), ...customers.map((row) => row.store_id)]);
  lookupError ||= Boolean(customerAppsError || namesError || storeRowsError);
  const customerName = new Map(names.map((row) => [row.id, row.full_name]));
  const storeName = new Map(storeRows.map((row) => [row.id, row.name]));
  const financial = term.length >= 2 ? await searchCommerce(client, q, all.map((item) => ({ ...item, customerName: customerName.get(item.customer_id) })), "operator") : null;
  lookupError ||= Boolean(financial?.error);
  const counts: Record<SearchType, number> = { clientes: customers.length, solicitacoes: all.length, lojas: stores.length,
    vendas: financial?.vendas.length ?? 0, boletos: financial?.boletos.length ?? 0, antecipacoes: financial?.antecipacoes.length ?? 0 };
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const show = (kind: SearchType) => !only || only === kind;
  const typeHref = (kind: SearchType | "") => `/operador/busca?${new URLSearchParams({ ...(sealedRef ? { ref: sealedRef } : { q }), ...(kind ? { tipo: kind } : {}) })}`;

  return <div className="page-content ob-page">
    <SearchKeys />
    <header className="ob-hello"><div><p>Busca</p><h1>{displayQuery ? `Resultados para “${displayQuery}”` : q ? "Resultados da busca" : "Buscar"}</h1></div></header>
    <SearchForm to="/operador/busca" role="search" className="bs-form">
      <label className="ob-search"><Search size={16} aria-hidden="true" /><span className="screen-reader-only">Buscar</span>
        <input id="search-page" name="q" type="search" defaultValue={displayQuery} minLength={2} maxLength={100} placeholder={searchFields} />
        {only && <input type="hidden" name="tipo" value={only} />}
        <button className="ob-btn is-dark" type="submit">Buscar</button></label>
      {canReadCpf && digits.length === 11 && <Link className="ob-btn" href={cpfHref(digits)}>Visão completa do CPF</Link>}
    </SearchForm>
    <p className="ob-quiet"><kbd>/</kbd> busca de qualquer tela · <kbd>↓</kbd> <kbd>↑</kbd> percorrem os resultados · <kbd>Enter</kbd> abre · <kbd>Esc</kbd> sai do campo</p>
    {q.length >= 2 && <nav className="ob-chips" aria-label="Tipo de resultado">
      <Link className="ob-chip" href={typeHref("")} aria-current={!only ? "true" : undefined}>Tudo {lookupError ? "" : total}</Link>
      {(Object.keys(TYPE_LABELS) as SearchType[]).map((kind) => <Link key={kind} className="ob-chip" href={typeHref(kind)} aria-current={only === kind ? "true" : undefined}>{TYPE_LABELS[kind]} {lookupError ? "" : counts[kind]}</Link>)}
    </nav>}
    {lookupError && <ErrorNote retry>Alguns resultados não puderam ser carregados. Confira a conexão e tente novamente; a busca pode estar incompleta.</ErrorNote>}
    {q.length < 2 && <p className="ob-ghost">Busque clientes, solicitações, lojas, vendas, boletos ou antecipações. Digite pelo menos dois caracteres.</p>}
    {!lookupError && q.length >= 2 && total === 0 && <p className="ob-ghost">Nada encontrado. Confira o valor digitado e tente novamente.</p>}
    {total > 0 && <div className="bs-groups">
      {show("clientes") && <section className="ob-card" aria-labelledby="bs-clientes"><div className="ob-head"><h2 id="bs-clientes">Clientes</h2><span className="ob-label">{customers.length}</span></div>
        {customers.length === 0 ? <p className="ob-ghost">Nenhum cliente.</p> : <ul className="ob-list">{customers.map((row) => <li key={row.id}><Link data-search-hit href={canReadCpf ? cpfHref(row.cpf) : `/operador/cpf/r/${row.id}`}>
          <span className="ob-txt"><strong>{row.full_name}</strong><small>{canReadCpf ? formatCpf(row.cpf) : row.cpf} · {row.phone} · {storeName.get(row.store_id) ?? ""}</small></span><span className="ob-arrow" aria-hidden="true">→</span></Link></li>)}</ul>}</section>}
      {show("solicitacoes") && <section className="ob-card" aria-labelledby="bs-solicitacoes"><div className="ob-head"><div><h2 id="bs-solicitacoes">Solicitações</h2><p>Pelo protocolo ou pelo cliente encontrado</p></div><span className="ob-label">{all.length}</span></div>
        {all.length === 0 ? <p className="ob-ghost">Nenhuma solicitação.</p> : <ul className="ob-list">{all.slice(0, 50).map((row) => <li key={row.id}><Link data-search-hit href={`/operador/solicitacoes/${row.id}`}>
          <span className="ob-txt"><strong>{customerName.get(row.customer_id) ?? "Cliente"} · {row.protocol}</strong><small>{storeName.get(row.store_id) ?? "—"} · {formatCents(Number(row.proposed_sale_amount_cents))} · {formatDateTime(row.created_at)}</small></span><ApplicationStatus status={row.status} /></Link></li>)}</ul>}</section>}
      {show("lojas") && <section className="ob-card" aria-labelledby="bs-lojas"><div className="ob-head"><h2 id="bs-lojas">Lojas</h2><span className="ob-label">{stores.length}</span></div>
        {stores.length === 0 ? <p className="ob-ghost">Nenhuma loja.</p> : <ul className="ob-list">{stores.map((row) => <li key={row.id}><Link data-search-hit href={`/operador/lojas/${row.id}`}>
          <span className="ob-txt"><strong>{row.name}</strong><small>{row.slug}</small></span><span className="ob-arrow" aria-hidden="true">→</span></Link></li>)}</ul>}</section>}
      {financial && (Object.keys(COMMERCE_LABELS) as CommerceKind[]).filter((kind) => show(kind) && (only || financial[kind].length > 0)).map((kind) => <CommerceSearchHits key={kind} kind={kind} hits={financial[kind]} />)}
    </div>}
  </div>;
}
