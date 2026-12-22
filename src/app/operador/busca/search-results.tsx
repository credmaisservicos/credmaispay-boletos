import Link from "next/link";
import { Search } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { selectByIds } from "@/lib/queries/batch";
import { COMMERCE_LABELS, searchCommerce, type CommerceKind } from "@/lib/queries/search-commerce";
import { SEARCH_TYPES, searchType, type SearchType } from "@/lib/operator/system-module";
import { APPLICATION_STATUS_LABELS, formatCents, formatCpf, formatDateTime } from "@/lib/ui/labels";
import * as masks from "@/lib/ui/masks";
import { queryText } from "@/lib/ui/search-params.mjs";
import { SearchKeys } from "./search-keys";
import "./operator-search.css";

type Customer = { id: string; store_id: string; full_name: string; cpf: string; phone: string };
type Application = { id: string; store_id: string; customer_id: string; protocol: string; status: string; proposed_sale_amount_cents: number; created_at: string };
const maskCpf = (value: string) => /^\*{3}\.\*{3}\.\*{3}-\d{2}$/.test(value) ? value : typeof masks.hideCpf === "function" ? masks.hideCpf(value) : value.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "***.$2.$3-**");
const TYPE_LABELS: Record<SearchType, string> = { clientes: "Clientes", solicitacoes: "Solicitações", lojas: "Lojas", ...COMMERCE_LABELS };

export async function OperatorSearchResults({ client, canReadCpf, query, sealedRef = "", type: typeParam }: { client: SupabaseClient; canReadCpf: boolean; query: string; sealedRef?: string; type?: string }) {
  const q = queryText(query);
  const displayQuery = canReadCpf || !sealedRef ? q : "";
  const searchFields = canReadCpf ? "Nome, CPF, telefone, protocolo ou referência" : "Nome, telefone, protocolo ou referência";
  const only = searchType(typeParam);
  const digits = q.replace(/\D/g, "");
  const term = q.replace(/[%_,()]/g, " ").trim();
  let customers: Customer[] = [], applications: Application[] = [], stores: { id: string; name: string; slug: string }[] = [];
  let lookupError = false;

  if (term.length >= 2) {
    const [{ data: customerRows, error: customerError }, { data: appRows, error: applicationError }, { data: storeRows, error: storeError }] = await Promise.all([
      client.rpc("operator_search_customers", { p_search: term }),
      client.from("applications").select("id, store_id, customer_id, protocol, status, proposed_sale_amount_cents, created_at").ilike("protocol", `%${term}%`).order("created_at", { ascending: false }).limit(20),
      client.from("stores").select("id, name, slug").or(`name.ilike.%${term}%,slug.ilike.%${term}%`).order("name").limit(10),
    ]);
    customers = (customerRows ?? []) as Customer[];
    if (!canReadCpf) customers = customers.map((row) => ({ ...row, cpf: maskCpf(row.cpf) }));
    applications = (appRows ?? []) as Application[];
    stores = (storeRows ?? []) as typeof stores;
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

  const counts: Record<SearchType, number> = {
    clientes: customers.length, solicitacoes: all.length, lojas: stores.length,
    vendas: financial?.vendas.length ?? 0, boletos: financial?.boletos.length ?? 0, antecipacoes: financial?.antecipacoes.length ?? 0,
  };
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const show = (kind: SearchType) => !only || only === kind;
  const typeHref = (kind: SearchType | "") => `/operador/busca?${new URLSearchParams({ ...(sealedRef ? { ref: sealedRef } : { q }), ...(kind ? { tipo: kind } : {}) })}`;
  const statusTone = (status: string) => status === "approved" || status === "sale_completed" ? "success" : status === "rejected" || status === "cancelled" ? "danger" : status === "submitted" ? "warning" : status === "in_review" || status === "needs_information" ? "info" : "neutral";

  return <AdminScreen>
    <SearchKeys />
    <AdminHeading eyebrow="Pesquisa global" title={displayQuery ? `Resultados para “${displayQuery}”` : q ? "Resultados da busca" : "Buscar"} description="Encontre clientes, solicitações, lojas, vendas, boletos e antecipações." />
    <AdminPanel>
      <form action="/operador/busca" method="get" role="search" className="a2-search-form">
        <label className="a2-search-input"><Search size={16} aria-hidden="true" /><span className="screen-reader-only">Buscar</span><input id="search-page" name="q" type="search" defaultValue={displayQuery} minLength={2} maxLength={100} placeholder={searchFields} />{only && <input type="hidden" name="tipo" value={only} />}</label>
        <button className="a2-button is-primary" type="submit">Buscar</button>
        {canReadCpf && digits.length === 11 && <Link className="a2-button is-secondary" href={cpfHref(digits)}>Abrir ficha do CPF</Link>}
      </form>
      <p className="a2-search-hint"><kbd>/</kbd> buscar <span>·</span> <kbd>↑</kbd>/<kbd>↓</kbd> percorrer resultados <span>·</span> <kbd>Enter</kbd> abrir <span>·</span> <kbd>Esc</kbd> sair do campo</p>
    </AdminPanel>

    {q.length >= 2 && <nav className="a2-search-types" aria-label="Filtrar por tipo">
      <Link className="a2-button is-secondary" href={typeHref("")} aria-current={!only ? "page" : undefined}>Tudo {!lookupError && total}</Link>
      {SEARCH_TYPES.map((kind) => <Link key={kind} className="a2-button is-secondary" href={typeHref(kind)} aria-current={only === kind ? "page" : undefined}>{TYPE_LABELS[kind]} {!lookupError && counts[kind]}</Link>)}
    </nav>}

    {lookupError && <AdminAlert tone="danger">Alguns resultados não puderam ser carregados. A busca pode estar incompleta; tente novamente.</AdminAlert>}
    {q.length < 2 && <AdminEmpty title="Digite pelo menos dois caracteres" description="Você pode buscar clientes, solicitações, lojas, vendas, boletos ou antecipações." />}
    {!lookupError && q.length >= 2 && total === 0 && <AdminEmpty title="Nenhum resultado encontrado" description="Confira o valor digitado e tente novamente." />}

    {total > 0 && <div className="a2-search-results">
      {show("clientes") && <AdminPanel title="Clientes" description={`${customers.length} resultado(s)`}>
        {customers.length ? <ul className="a2-search-list">{customers.map((row) => <li key={row.id}><Link data-search-hit href={canReadCpf ? cpfHref(row.cpf) : `/operador/cpf/r/${row.id}`}><span><strong>{row.full_name}</strong><small>{canReadCpf ? formatCpf(row.cpf) : row.cpf} · {row.phone} · {storeName.get(row.store_id) ?? "Loja não identificada"}</small></span><span aria-hidden="true">→</span></Link></li>)}</ul> : <p className="a2-search-none">Nenhum cliente.</p>}
      </AdminPanel>}

      {show("solicitacoes") && <AdminPanel title="Solicitações" description={`${all.length} resultado(s) · por protocolo ou cliente`}>
        {all.length ? <ul className="a2-search-list">{all.slice(0, 50).map((row) => <li key={row.id}><Link data-search-hit href={`/operador/solicitacoes/${row.id}`}><span><strong>{customerName.get(row.customer_id) ?? "Cliente"} · {row.protocol}</strong><small>{storeName.get(row.store_id) ?? "Loja não identificada"} · {formatCents(Number(row.proposed_sale_amount_cents))} · {formatDateTime(row.created_at)}</small></span><AdminBadge tone={statusTone(row.status)}>{APPLICATION_STATUS_LABELS[row.status] ?? row.status}</AdminBadge></Link></li>)}</ul> : <p className="a2-search-none">Nenhuma solicitação.</p>}
      </AdminPanel>}

      {show("lojas") && <AdminPanel title="Lojas" description={`${stores.length} resultado(s)`}>
        {stores.length ? <ul className="a2-search-list">{stores.map((row) => <li key={row.id}><Link data-search-hit href={`/operador/lojas/${row.id}`}><span><strong>{row.name}</strong><small>{row.slug}</small></span><span aria-hidden="true">→</span></Link></li>)}</ul> : <p className="a2-search-none">Nenhuma loja.</p>}
      </AdminPanel>}

      {financial && (Object.keys(COMMERCE_LABELS) as CommerceKind[]).filter((kind) => show(kind) && (only || financial[kind].length > 0)).map((kind) => <AdminPanel key={kind} title={COMMERCE_LABELS[kind]} description={`${financial[kind].length} resultado(s)`}>
        {financial[kind].length ? <ul className="a2-search-list">{financial[kind].map((item) => <li key={item.id}><Link href={item.href} data-search-hit><span><strong>{item.label} · {formatCents(item.amountCents)}</strong>{item.detail && <small>{item.detail}</small>}</span><span aria-hidden="true">→</span></Link></li>)}</ul> : <p className="a2-search-none">Nenhum resultado deste tipo.</p>}
      </AdminPanel>)}
    </div>}
  </AdminScreen>;
}
