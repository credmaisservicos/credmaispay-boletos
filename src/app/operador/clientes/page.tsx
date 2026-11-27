import { TableScroll } from "@/components/ui/data-table";
import { fullCpfExportHref } from "@/lib/auth/step-up-target";
import { cpfHref, openDocument, sealDocument, searchTerm } from "@/lib/security/document-ref.mjs";
import { SearchForm } from "@/components/search-form";
import Link from "next/link";
import { Download, MessageCircle, Phone } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { CUSTOMER_FILTERS, ON_TIME_MIN, isGoodPayer, loadOperatorCustomers, type OperatorCustomer } from "@/lib/operator/customers";
import { initials, telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { formatCents, formatCpf } from "@/lib/ui/labels";
import "./clientes.css";

const PAGE = 50;

/** All customers of every store, one line per CPF, as a dense list with a side preview of the chosen customer. */
export default async function OperatorCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; pagina?: string; ver?: string; ref?: string }> }) {
  const { client, membership } = await requireOperator();
  const canExport = operatorCan(membership.operator_role, "admin");
  const canReadCpf = operatorCan(membership.operator_role, "credit");
  const params = await searchParams;
  const { term, ref } = searchTerm(params);
  const raw = term.replace(/[%_,()]/g, " ").slice(0, 100);
  const searchFields = canReadCpf ? "Nome, CPF ou telefone" : "Nome ou telefone";
  const filter = typeof params.filtro === "string" && Object.hasOwn(CUSTOMER_FILTERS, params.filtro) ? params.filtro : "";
  const page = Math.max(1, Math.floor(Number(params.pagina)) || 1);
  const { rows, total, storeName, error } = await loadOperatorCustomers(client, raw, filter, PAGE, (page - 1) * PAGE);
  const link = (extra: Record<string, string>, base = "/operador/clientes") => { const search = new URLSearchParams(); if (ref) search.set("ref", ref); else if (raw) search.set("q", raw); if (filter) search.set("filtro", filter); for (const [key, value] of Object.entries(extra)) { if (value) search.set(key, value); else search.delete(key); } const text = search.toString(); return text ? `${base}?${text}` : base; };
  const selected = canReadCpf ? openDocument(params.ver) ?? params.ver : params.ver;
  const chosen = selected ? rows.find(row => (canReadCpf ? row.cpf : row.customerId) === selected) : undefined;
  const cpfLabel = (row: OperatorCustomer) => {
    if (canReadCpf) return formatCpf(row.cpf);
    const digits = row.cpf.replace(/\D/g, "");
    return digits.length >= 2 ? `***.***.***-${digits.slice(-2)}` : "—";
  };
  const exportHref = link({ pagina: "" }, "/operador/clientes/csv");

  return <div className="page-content ob-page cl-page">
    <header className="ob-hello">
      <h1>Clientes</h1>
      <div className="ob-acts">{canExport && <><a className="ob-btn" href={exportHref}><Download size={14} aria-hidden="true" /> Exportar CSV</a><a className="ob-btn" href={fullCpfExportHref(exportHref)}>CSV com CPF completo</a></>}</div>
    </header>

    <section className="ob-card" aria-labelledby="operator-customers-list">
      <div className="ob-head"><div><h2 id="operator-customers-list">Clientes cadastrados</h2><p>Um cadastro por CPF em toda a rede</p></div></div>
      <SearchForm key={link({})} to="/operador/clientes" className="ob-list-tools" role="search">
        <label className="ob-list-field ob-list-search" htmlFor="customers-q">Buscar cliente
          <input id="customers-q" name="q" type="search" defaultValue={canReadCpf || !ref ? raw : ""} maxLength={100} autoComplete="off" placeholder={searchFields} />
        </label>
        <label className="ob-list-field" htmlFor="customers-segment">Segmento
          <select id="customers-segment" name="filtro" defaultValue={filter}><option value="">Todos os clientes</option>{Object.entries(CUSTOMER_FILTERS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        </label>
        <button className="ob-btn is-dark" type="submit">Aplicar</button>
      </SearchForm>
      {!error && <div className="ob-list-meta">
        <span>{total} {total === 1 ? "cliente" : "clientes"}</span>
        {(raw || filter) && <Link href="/operador/clientes">Limpar filtros</Link>}
      </div>}
      {filter === "bons" && <p className="ob-quiet">Sem parcela vencida e com ao menos uma compra quitada ou {ON_TIME_MIN} parcelas pagas até o vencimento.</p>}
      {error && <ErrorNote retry>Não foi possível carregar os clientes.</ErrorNote>}
      <div className={chosen ? "cl-split has-preview" : "cl-split"}>
        <div className="cl-list">
          {!error && rows.length === 0 && <div className="cl-empty"><strong>{raw || filter ? "Nenhum cliente encontrado." : "Nenhum cliente cadastrado ainda."}</strong><span>{raw || filter ? `Confira a busca por ${searchFields.toLowerCase()} ou retire o filtro.` : "Os clientes aparecem aqui quando as lojas enviam a primeira ficha."}</span>{(raw || filter) ? <Link className="ob-btn is-dark" href="/operador/clientes">Ver todos</Link> : <Link className="ob-btn is-dark" href="/operador/lojas">Ver lojas</Link>}</div>}
          {rows.length > 0 && <TableScroll label="Clientes encontrados" className="cl-scroll"><table className="cl-table">
            <thead><tr><th scope="col">Cliente</th><th scope="col">Lojas</th><th scope="col">Compras</th><th scope="col">Em aberto</th><th scope="col">Vencido</th></tr></thead>
            <tbody>{rows.map((row, index) => {
              const rowRef = canReadCpf ? sealDocument(row.cpf) : row.customerId;
              return <tr key={(canReadCpf ? row.cpf : row.customerId) ?? index} className={`${row.overdue ? "is-late" : ""}${chosen === row ? " is-chosen" : ""}`}>
              <td>{rowRef ? <Link className="row-title" href={link({ ver: rowRef, pagina: page > 1 ? String(page) : "" })} aria-current={chosen === row ? "true" : undefined}>{row.name}</Link> : <strong>{row.name}</strong>}<small>CPF {cpfLabel(row)}{filter === "aniversariantes" && row.birthDate ? ` · aniversário ${row.birthDate.slice(8, 10)}/${row.birthDate.slice(5, 7)}` : ""}{isGoodPayer(row) ? ` · bom pagador (${row.paidOff} quitada(s), ${row.onTime} em dia)` : ""}</small></td>
              <td>{[...row.stores].map((id) => storeName.get(id) ?? "Loja").join(", ")}</td>
              <td>{row.purchases}</td>
              <td className="cl-money">{formatCents(row.open)}</td>
              <td className={`cl-money${row.overdue ? " cl-bad" : ""}`}>{formatCents(row.overdue)}{row.overdue > 0 && <span className="sale-progress is-risk" role="img" aria-label={`${row.open ? Math.round(row.overdue / row.open * 100) : 0}% vencido`}><i style={{ width: `${row.open ? Math.min(100, row.overdue / row.open * 100) : 0}%` }} /></span>}</td>
            </tr>; })}</tbody>
          </table></TableScroll>}
        </div>
        {chosen && <aside className="cl-preview" aria-label="Prévia do cliente">
            <div className="cl-id"><span className="ob-ico" aria-hidden="true">{initials(chosen.name)}</span><div><h2>{chosen.name}</h2><p>CPF {cpfLabel(chosen)}</p></div></div>
            <p className="ob-quiet">Os valores abaixo somam as compras do cliente nas lojas listadas.</p>
            <dl className="cl-facts">
              <div><dt>Em aberto</dt><dd>{formatCents(chosen.open)}</dd></div>
              <div><dt>Vencido</dt><dd className={chosen.overdue ? "cl-bad" : undefined}>{formatCents(chosen.overdue)}</dd></div>
              <div><dt>Compras ativas</dt><dd>{chosen.purchases}</dd></div>
              <div><dt>Quitadas</dt><dd>{chosen.paidOff}</dd></div>
            </dl>
            <p className="ob-quiet">{chosen.phone}{chosen.city ? ` · ${chosen.city}` : ""}</p>
            <p className="ob-quiet">{[...chosen.stores].map((id) => storeName.get(id) ?? "Loja").join(", ")}</p>
            <div className="ob-acts">
              {canReadCpf && <><Link className="ob-btn is-dark" href={cpfHref(chosen.cpf)}>Abrir ficha</Link>
                <Link className="ob-btn" href={`/operador/consultas?ref=${sealDocument(chosen.cpf) ?? ""}#consultar`}>Consultar CPF</Link></>}
              {telHref(chosen.phone) && <a className="ob-btn" href={telHref(chosen.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}
              {whatsappHref(chosen.phone) && <a className="ob-btn" href={whatsappHref(chosen.phone)!} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" /> WhatsApp</a>}
            </div>
        </aside>}
      </div>
      <ListPagination page={page} count={total} pageSize={PAGE} href={(n) => link({ pagina: String(n) })} label="Páginas" />
    </section>
  </div>;
}
