import { TableScroll } from "@/components/ui/data-table";
import type { Metadata } from "next";
import Link from "next/link";
import { FinanceHeading } from "@/components/finance-workspace";
import { ListPagination } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { movementFilters, movementHref, MOVEMENTS_PAGE_SIZE, MOVEMENT_VIEWS, readOperatorMovements } from "@/lib/operator/movements";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { queryText } from "@/lib/ui/search-params.mjs";

export const metadata: Metadata = { title: "Movimentações financeiras · CredMaisPay" };

export default async function OperatorMovements({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const today = todayInBrazil();
  const filters = movementFilters(query, today.slice(0, 7));
  const enteredProtocol = queryText(query.protocolo, 16).toUpperCase();
  const protocol = /^CP-[A-Z0-9]{8}$/.test(enteredProtocol) ? enteredProtocol : "";
  const invalidReference = query.referencia !== undefined && query.referencia !== "" && !filters.reference;
  const result = await readOperatorMovements(filters, protocol);

  return <div className="page-content ob-page">
    <FinanceHeading title="Movimentações financeiras" description="Consulte emissões, baixas, recebimentos e transferências por período ou identificador." backHref="/operador/financeiro" />
    <nav className="ob-chips" aria-label="Tipos de movimentação">
      {Object.entries(MOVEMENT_VIEWS).map(([view, item]) => <Link className={view === filters.view ? "ob-chip is-on" : "ob-chip"} key={view} aria-current={view === filters.view ? "page" : undefined} href={movementHref({ ...filters, view: view as typeof filters.view, page: 1 })}>{item.label}</Link>)}
    </nav>
    <section className="ob-card" aria-labelledby="movement-view-title">
      <div className="ob-head"><div><h2 id="movement-view-title">{MOVEMENT_VIEWS[filters.view].label}</h2><p>{MOVEMENT_VIEWS[filters.view].basis} Horário de Brasília.</p></div></div>
      <form className="inline-actions" method="get">
        <input type="hidden" name="tipo" value={filters.view} />
        <label className="form-field">Mês<input name="mes" type="month" defaultValue={filters.month} min="2020-01" max={today.slice(0, 7)} required /></label>
        <label className="form-field">{filters.view === "baixas" ? "Identificador da parcela ou Asaas" : "Identificador Asaas"}<input name="referencia" type="search" pattern={String.raw`(?=.*[A-Za-z_\x2D])[A-Za-z0-9_:\x2D]{1,140}`} maxLength={140} defaultValue={filters.reference} placeholder="Identificador exato" /></label>
        <button className="button-primary" type="submit">Filtrar</button>
        {filters.reference && <Link className="button-secondary" href={movementHref({ ...filters, reference: "", page: 1 })}>Limpar identificador</Link>}
      </form>
      {filters.byReference && <p className="ob-quiet" role="status">Consultando este identificador em todos os meses. Use Filtrar para consultar somente o mês selecionado.</p>}
      {invalidReference ? <ErrorNote>Confira o identificador informado e tente de novo.</ErrorNote>
        : result.status === "preview" ? <p className="ob-quiet">O histórico bancário fica disponível na operação real.</p>
          : result.status === "unavailable" ? <ErrorNote retry>Não foi possível carregar as movimentações deste recorte.</ErrorNote>
            : result.rows.length === 0 ? <p className="ob-quiet">Nenhum registro nesta página e neste recorte.</p>
              : <TableScroll label={MOVEMENT_VIEWS[filters.view].label} className="operator-finance-scroll">
                <table className="data-table operator-finance-table" role="table"><caption className="sr-only">{MOVEMENT_VIEWS[filters.view].label} de {filters.month}</caption>
                  <thead><tr><th scope="col">Operação</th><th scope="col">Data do registro</th><th scope="col">Identificador</th><th scope="col">Valor</th><th scope="col">Detalhe</th></tr></thead>
                  <tbody>{result.rows.map((row) => <tr key={row.key}>
                    <td className="finance-identity"><strong className="row-title">{row.label}</strong></td><td data-label="Data do registro"><time dateTime={row.date}>{formatDateTime(row.date)}</time></td><td className="break-all" data-label="Identificador">{row.reference}</td>
                    <td className="finance-amount" data-label="Valor">{row.value === null ? "—" : formatCents(row.value)}{row.fee !== undefined && row.net !== undefined && <small>Tarifa {formatCents(row.fee)} · líquido {formatCents(row.net)}</small>}</td>
                    <td className="finance-actions">{row.href && <Link className="table-link" href={row.href}>{row.action}</Link>}</td>
                  </tr>)}</tbody>
                </table>
              </TableScroll>}
      {result.status === "ok" && !invalidReference && <ListPagination page={filters.page} count={result.count} pageSize={MOVEMENTS_PAGE_SIZE} href={(page) => movementHref({ ...filters, page })} label="Páginas de movimentações" />}
    </section>
    <section className="ob-card" aria-labelledby="movement-purchase-title">
      <div className="ob-head"><div><h2 id="movement-purchase-title">Abrir uma compra pelo protocolo</h2><p>Consulte a ficha para ver baixas internas e os lançamentos da compra.</p></div></div>
      <form className="inline-actions" method="get">
        <input type="hidden" name="tipo" value={filters.view} /><input type="hidden" name="mes" value={filters.month} />
        {filters.reference && <input type="hidden" name="referencia" value={filters.reference} />}
        <label className="form-field">Protocolo<input name="protocolo" type="search" maxLength={11} defaultValue={enteredProtocol} placeholder="CP-00000000" required /></label>
        <button className="button-secondary" type="submit">Buscar compra</button>
      </form>
      {enteredProtocol && <div className="mt-3">{result.purchaseId ? <Link href={`/operador/solicitacoes/${result.purchaseId}`} className="table-link">Abrir compra {protocol}</Link>
        : <p role="status">{!protocol ? "Informe o protocolo completo da compra." : result.protocolError || result.status !== "ok" ? "A consulta da compra está indisponível." : "Nenhuma compra encontrada para este protocolo."}</p>}</div>}
    </section>
    <div className="inline-actions"><Link className="button-secondary" href="/operador/conciliacao?historico=1">Histórico de conferências</Link><Link className="button-secondary" href={`/operador/fechamento?mes=${filters.month}`}>Fechamento do mês</Link></div>
  </div>;
}
