import { Download, MessageCircle, Phone } from "lucide-react";
import Link from "next/link";
import { AdminAlert, AdminEmpty, AdminPagination, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { OperatorCustomerSearch } from "./operator-customer-search";
import { fullCpfExportHref } from "@/lib/auth/step-up-target";
import { cpfHref, openDocument, sealDocument, searchTerm } from "@/lib/security/document-ref.mjs";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { CUSTOMER_FILTERS, ON_TIME_MIN, isGoodPayer, loadOperatorCustomers, type OperatorCustomer } from "@/lib/operator/customers";
import { initials, telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { formatCents, formatCpf } from "@/lib/ui/labels";
import "./operator-customers.css";

const PAGE = 50;
export default async function OperatorCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; loja?: string; pagina?: string; ver?: string; ref?: string }> }) {
  const { client, membership } = await requireOperator();
  const canExport = operatorCan(membership.operator_role, "admin");
  const canReadCpf = operatorCan(membership.operator_role, "credit");
  const params = await searchParams;
  const { term, ref } = searchTerm(params);
  const raw = term.replace(/[%_,()]/g, " ").slice(0, 100);
  const searchFields = canReadCpf ? "Nome, CPF ou telefone" : "Nome ou telefone";
  const filter = typeof params.filtro === "string" && Object.hasOwn(CUSTOMER_FILTERS, params.filtro) ? params.filtro : "";
  const page = Math.max(1, Math.floor(Number(params.pagina)) || 1);
  const { data: storeRows } = await client.from("stores").select("id, name").order("name");
  const stores = (storeRows ?? []) as { id: string; name: string }[];
  const store = stores.some((row) => row.id === params.loja) ? params.loja! : "";
  const { rows, total, storeName, error } = await loadOperatorCustomers(client, raw, filter, PAGE, (page - 1) * PAGE, store || null);
  const href = (extra: Record<string, string>) => { const search = new URLSearchParams(); if (ref) search.set("ref", ref); else if (raw) search.set("q", raw); if (filter) search.set("filtro", filter); if (store) search.set("loja", store); for (const [key, value] of Object.entries(extra)) { if (value) search.set(key, value); else search.delete(key); } const query = search.toString(); return query ? `/operador/clientes?${query}` : "/operador/clientes"; };
  const selected = canReadCpf ? openDocument(params.ver) ?? params.ver : params.ver;
  const chosen = selected ? rows.find((row) => (canReadCpf ? row.cpf : row.customerId) === selected) : undefined;
  const cpfLabel = (row: OperatorCustomer) => {
    if (canReadCpf) return formatCpf(row.cpf);
    const digits = row.cpf.replace(/\D/g, "");
    return digits.length >= 2 ? `***.***.***-${digits.slice(-2)}` : "—";
  };
  const exportHref = href({ pagina: "" }).replace(/^\/operador\/clientes/, "/operador/clientes/csv");

  return <AdminScreen>
    <div className="screen-head"><div className="titles"><h1>Clientes</h1><p className="lede">Todos os clientes da rede, com compras, saldo em aberto e situação.</p></div>{canExport && <div className="head-actions"><a className="btn" href={exportHref}><Download size={14} aria-hidden="true" /> Exportar CSV</a><a className="btn" href={fullCpfExportHref(exportHref)}>CSV com CPF completo</a></div>}</div>
    <AdminPanel title="Cadastros" description="Um registro por CPF em toda a rede." className="card">
      <div className="a2-customer-filters">
        <OperatorCustomerSearch query={canReadCpf || !ref ? raw : ""} filter={filter} store={store} stores={stores} placeholder={searchFields} />
        <nav className="tabs" aria-label="Filtrar clientes">
          {[...[ ["", "Todos"] as const ], ...Object.entries(CUSTOMER_FILTERS)].map(([key, label]) => <Link className={`tab${filter === key ? " active" : ""}`} key={key} href={href({ filtro: key, pagina: "" })} aria-current={filter === key ? "page" : undefined}>{label}</Link>)}
        </nav>
      </div>
      {filter === "bons" && <AdminAlert>Clientes sem parcelas vencidas e com compra quitada ou pelo menos {ON_TIME_MIN} parcelas pagas em dia.</AdminAlert>}
      {error && <AdminAlert tone="danger">Não foi possível carregar os clientes. Atualize para tentar novamente.</AdminAlert>}
      {!error && <p className="a2-customer-count">{total} {total === 1 ? "cliente" : "clientes"}{store && ` em ${storeName.get(store) ?? stores.find((row) => row.id === store)?.name ?? "uma loja"}`}{(raw || filter || store) && <> · <Link href="/operador/clientes">Limpar filtros</Link></>}</p>}
      {!error && rows.length === 0 && <AdminEmpty title={raw || filter ? "Nenhum cliente encontrado" : "Nenhum cliente cadastrado"} description={raw || filter ? `Confira a busca por ${searchFields.toLowerCase()} ou retire o filtro.` : "Os clientes aparecem quando as lojas enviam a primeira ficha."} action={(raw || filter) ? <Link className="a2-button" href="/operador/clientes">Ver todos</Link> : undefined} />}
      {rows.length > 0 && <div className="table-wrap"><table className="tbl"><caption className="screen-reader-only">Clientes encontrados</caption><thead><tr><th scope="col">Cliente</th><th scope="col">Lojas</th><th scope="col">Compras</th><th scope="col" className="r">Em aberto</th><th scope="col" className="r">Vencido</th></tr></thead><tbody>{rows.map((row, index) => {
        const rowRef = canReadCpf ? sealDocument(row.cpf) : row.customerId;
        return <tr key={(canReadCpf ? row.cpf : row.customerId) ?? index}>
          <td>{rowRef ? <Link className="a2-customer-name" href={href({ ver: rowRef, pagina: page > 1 ? String(page) : "" })} aria-current={chosen === row ? "true" : undefined}>{row.name}</Link> : <strong>{row.name}</strong>}<small>CPF {cpfLabel(row)}{filter === "aniversariantes" && row.birthDate ? ` · aniversário ${row.birthDate.slice(8, 10)}/${row.birthDate.slice(5, 7)}` : ""}{isGoodPayer(row) ? ` · bom pagador (${row.paidOff} quitada(s), ${row.onTime} em dia)` : ""}</small></td>
          <td>{[...row.stores].map((id) => storeName.get(id) ?? "Loja").join(", ")}</td><td>{row.purchases}</td><td className="r">{formatCents(row.open)}</td><td className="r">{row.overdue > 0 ? <span className="badge b-red">{formatCents(row.overdue)}</span> : formatCents(row.overdue)}</td>
        </tr>;
      })}</tbody></table></div>}
      <AdminPagination page={page} count={total} pageSize={PAGE} href={(value) => href({ pagina: String(value) })} label="Páginas de clientes" />
    </AdminPanel>
    {chosen && <AdminPanel title="Resumo do cliente" className="a2-customer-profile card">
      <header><span aria-hidden="true">{initials(chosen.name)}</span><div><h2>{chosen.name}</h2><p>CPF {cpfLabel(chosen)}</p></div></header>
      <p>Valores somados nas lojas listadas.</p>
      <dl><div><dt>Em aberto</dt><dd>{formatCents(chosen.open)}</dd></div><div><dt>Vencido</dt><dd>{formatCents(chosen.overdue)}</dd></div><div><dt>Compras ativas</dt><dd>{chosen.purchases}</dd></div><div><dt>Quitadas</dt><dd>{chosen.paidOff}</dd></div></dl>
      <p>{chosen.phone}{chosen.city ? ` · ${chosen.city}` : ""}</p><p>{[...chosen.stores].map((id) => storeName.get(id) ?? "Loja").join(", ")}</p>
      <div className="a2-customer-links">{canReadCpf && <><Link className="a2-button is-primary" href={cpfHref(chosen.cpf)}>Abrir ficha</Link><Link className="a2-button" href={`/operador/consultas?ref=${sealDocument(chosen.cpf) ?? ""}#consultar`}>Consultar CPF</Link></>}{telHref(chosen.phone) && <a className="a2-button" href={telHref(chosen.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}{whatsappHref(chosen.phone) && <a className="a2-button" href={whatsappHref(chosen.phone)!} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" /> WhatsApp</a>}</div>
    </AdminPanel>}
  </AdminScreen>;
}
