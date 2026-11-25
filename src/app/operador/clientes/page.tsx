import { cpfHref, openDocument, sealDocument, searchTerm } from "@/lib/security/document-ref.mjs";
import { SearchForm } from "@/components/search-form";
import Link from "next/link";
import { Download, MessageCircle, Phone, Search } from "lucide-react";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { CUSTOMER_FILTERS, ON_TIME_MIN, isGoodPayer, loadOperatorCustomers } from "@/lib/operator/customers";
import { initials, telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { formatCents, formatCpf } from "@/lib/ui/labels";
import "./clientes.css";

const PAGE = 50;
const HINT: Record<string, string> = { ativos: "Têm parcela a pagar", atraso: "Cobre ou ofereça acordo", aniversariantes: "Boa hora para um contato", bons: "Candidatos a pré-aprovado" };

/** All customers of every store, one line per CPF, as a dense list with a side preview of the chosen customer. */
export default async function OperatorCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; pagina?: string; ver?: string; ref?: string }> }) {
  const { client, membership } = await requireOperator();
  const canExport = operatorCan(membership.operator_role ?? "admin", "admin");
  const params = await searchParams;
  const { term, ref } = searchTerm(params);
  const raw = term.replace(/[%_,()]/g, " ").slice(0, 100);
  const filter = params.filtro && params.filtro in CUSTOMER_FILTERS ? params.filtro : "";
  const page = Math.max(1, Math.floor(Number(params.pagina)) || 1);
  const { rows, total, storeName, error } = await loadOperatorCustomers(client, raw, filter, PAGE, (page - 1) * PAGE);
  const link = (extra: Record<string, string>, base = "/operador/clientes") => { const search = new URLSearchParams(); if (ref) search.set("ref", ref); else if (raw) search.set("q", raw); if (filter) search.set("filtro", filter); for (const [key, value] of Object.entries(extra)) { if (value) search.set(key, value); else search.delete(key); } const text = search.toString(); return text ? `${base}?${text}` : base; };
  const chosenCpf = openDocument(params.ver) ?? params.ver;
  const chosen = rows.find((row) => row.cpf === chosenCpf);
  const overdueRows = rows.filter((row) => row.overdue > 0).length;

  return <div className="page-content ob-page cl-page">
    <header className="ob-hello">
      <div><p>Todos os clientes da rede, um por CPF, com compras, saldo em aberto e atraso.</p><h1>Clientes</h1></div>
      <div className="ob-acts">{canExport && <a className="ob-btn" href={link({ pagina: "" }, "/operador/clientes/csv")}><Download size={14} aria-hidden="true" /> Exportar CSV</a>}</div>
    </header>

    <div className="cl-top">
      <section className="ob-card ob-dark" aria-label="Clientes encontrados">
        <div className="ob-head"><div><h2>{filter ? CUSTOMER_FILTERS[filter] : raw ? "Resultado da busca" : "Toda a base"}</h2><p>{filter ? HINT[filter] : "Um cliente por CPF, em todas as lojas"}</p></div></div>
        <strong className="ob-big"><CountUp value={total} /></strong>
        <small className="ob-label">{error ? "não foi possível contar" : overdueRows ? `${overdueRows} em atraso nesta página` : "cliente(s)"}</small>
      </section>
      <details className="ob-card" open={Boolean(filter)}>
        <summary className="disclosure-button">Filtrar por segmento{filter ? ` · ${CUSTOMER_FILTERS[filter]}` : ""}</summary>
        <div className="ob-chips">
          <Link className="ob-chip" href={link({ filtro: "", pagina: "", ver: "" })} aria-current={!filter ? "page" : undefined}>Todos</Link>
          {Object.entries(CUSTOMER_FILTERS).map(([key, label]) => <Link key={key} className="ob-chip" href={link({ filtro: key, pagina: "", ver: "" })} aria-current={filter === key ? "page" : undefined}>{label}</Link>)}
        </div>
        <p className="ob-quiet">{filter ? HINT[filter] : "Escolha um segmento para trabalhar: cobrar quem atrasa, oferecer crédito a quem paga em dia."}{filter === "bons" && ` Sem parcela vencida e com ao menos uma compra quitada ou ${ON_TIME_MIN} parcelas pagas até o vencimento.`}</p>
      </details>
    </div>

    <section className="ob-card" aria-label="Lista de clientes">
      <SearchForm to="/operador/clientes" className="search-form" role="search">
        <label className="screen-reader-only" htmlFor="customers-q">Nome, CPF ou telefone</label>
        <input id="customers-q" name="q" type="search" defaultValue={raw} placeholder="Nome, CPF ou telefone" />
        {filter && <input type="hidden" name="filtro" value={filter} />}
        <button className="button-secondary" type="submit"><Search size={14} aria-hidden="true" /> Buscar</button>
      </SearchForm>
      {error && <ErrorNote retry>Não foi possível carregar os clientes.</ErrorNote>}
      <div className="cl-split">
        <div className="cl-list">
          {!error && rows.length === 0 && <div className="cl-empty"><strong>{raw || filter ? "Nenhum cliente encontrado." : "Nenhum cliente cadastrado ainda."}</strong><span>{raw || filter ? "Confira o nome ou CPF digitado, ou tire o filtro." : "Os clientes aparecem aqui quando as lojas enviam a primeira ficha."}</span>{(raw || filter) ? <Link className="ob-btn is-dark" href="/operador/clientes">Ver todos</Link> : <Link className="ob-btn is-dark" href="/operador/lojas">Ver lojas</Link>}</div>}
          {rows.length > 0 && <div className="cl-scroll"><table className="cl-table">
            <thead><tr><th scope="col">Cliente</th><th scope="col">Lojas</th><th scope="col">Compras</th><th scope="col">Em aberto</th><th scope="col">Vencido</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.cpf} className={`${row.overdue ? "is-late" : ""}${chosen?.cpf === row.cpf ? " is-chosen" : ""}`}>
              <td><Link className="row-title" href={link({ ver: sealDocument(row.cpf) ?? "", pagina: page > 1 ? String(page) : "" })} aria-current={chosen?.cpf === row.cpf ? "true" : undefined}>{row.name}</Link><small>CPF {formatCpf(row.cpf)}{filter === "aniversariantes" && row.birthDate ? ` · aniversário ${row.birthDate.slice(8, 10)}/${row.birthDate.slice(5, 7)}` : ""}{isGoodPayer(row) ? ` · bom pagador (${row.paidOff} quitada(s), ${row.onTime} em dia)` : ""}</small></td>
              <td>{[...row.stores].map((id) => storeName.get(id) ?? "Loja").join(", ")}</td>
              <td>{row.purchases}</td>
              <td className="cl-money">{formatCents(row.open)}</td>
              <td className={`cl-money${row.overdue ? " cl-bad" : ""}`}>{formatCents(row.overdue)}<span className="sale-progress is-risk" role="img" aria-label={`${row.open ? Math.round(row.overdue / row.open * 100) : 0}% vencido`}><i style={{ width: `${row.open ? Math.min(100, row.overdue / row.open * 100) : 0}%` }} /></span></td>
            </tr>)}</tbody>
          </table></div>}
        </div>
        <aside className="cl-preview" aria-label="Prévia do cliente">
          {!chosen ? <div className="cl-pick"><strong>Escolha um cliente</strong><span>Toque num nome para ver saldo, contato e atalhos aqui, sem sair da lista.</span></div> : <>
            <div className="cl-id"><span className="ob-ico" aria-hidden="true">{initials(chosen.name)}</span><div><h2>{chosen.name}</h2><p>CPF {formatCpf(chosen.cpf)}</p></div></div>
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
              <Link className="ob-btn is-dark" href={cpfHref(chosen.cpf)}>Abrir ficha</Link>
              <Link className="ob-btn" href={`/operador/consultas?ref=${sealDocument(chosen.cpf) ?? ""}#consultar`}>Consultar CPF</Link>
              {telHref(chosen.phone) && <a className="ob-btn" href={telHref(chosen.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}
              {whatsappHref(chosen.phone) && <a className="ob-btn" href={whatsappHref(chosen.phone)!} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" /> WhatsApp</a>}
            </div>
          </>}
        </aside>
      </div>
      <ListPagination page={page} count={total} pageSize={PAGE} href={(n) => link({ pagina: String(n) })} label="Páginas" />
    </section>
  </div>;
}
