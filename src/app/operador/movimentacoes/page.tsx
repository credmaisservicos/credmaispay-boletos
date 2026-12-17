import type { Metadata } from "next";
import Link from "next/link";
import { AdminAlert, AdminEmpty, AdminHeading, AdminPanel, AdminPagination, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { movementFilters, movementHref, MOVEMENTS_PAGE_SIZE, MOVEMENT_VIEWS, readOperatorMovements } from "@/lib/operator/movements";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { queryText } from "@/lib/ui/search-params.mjs";
import "./operator-movements.css";

export const metadata: Metadata = { title: "Movimentações financeiras · CredCompras" };

export default async function OperatorMovements({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const today = todayInBrazil();
  const filters = movementFilters(query, today.slice(0, 7));
  const enteredProtocol = queryText(query.protocolo, 16).toUpperCase();
  const protocol = /^CP-[A-Z0-9]{8}$/.test(enteredProtocol) ? enteredProtocol : "";
  const invalidReference = query.referencia !== undefined && query.referencia !== "" && !filters.reference;
  const result = await readOperatorMovements(filters, protocol);
  return <AdminScreen>
    <AdminHeading eyebrow="Financeiro" title="Movimentações financeiras" description="Consulte emissões, baixas, recebimentos e transferências por período ou identificador." actions={<Link className="a2-button is-secondary" href="/operador/financeiro">Voltar ao financeiro</Link>} />
    <nav className="a2-movement-tabs" aria-label="Tipo de movimentação">{Object.entries(MOVEMENT_VIEWS).map(([view, item]) => <Link key={view} aria-current={view === filters.view ? "page" : undefined} href={movementHref({ ...filters, view: view as typeof filters.view, page: 1 })}>{item.label}</Link>)}</nav>
    <AdminPanel title={MOVEMENT_VIEWS[filters.view].label} description={`${MOVEMENT_VIEWS[filters.view].basis} Horário de Brasília.`}>
      <form className="a2-movement-filters" method="get"><input type="hidden" name="tipo" value={filters.view} /><label className="a2-field">Mês<input name="mes" type="month" defaultValue={filters.month} min="2020-01" max={today.slice(0, 7)} required /></label><label className="a2-field">{filters.view === "baixas" ? "Identificador da parcela ou Asaas" : "Identificador Asaas"}<input name="referencia" type="search" pattern={String.raw`(?=.*[A-Za-z_\x2D])[A-Za-z0-9_:\x2D]{1,140}`} maxLength={140} defaultValue={filters.reference} placeholder="Identificador exato" /></label><button className="a2-button is-primary" type="submit">Filtrar</button>{filters.reference && <Link className="a2-button is-secondary" href={movementHref({ ...filters, reference: "", page: 1 })}>Limpar identificador</Link>}</form>
      {filters.byReference && <AdminAlert>Consultando este identificador em todos os meses. Use o filtro para limitar ao mês selecionado.</AdminAlert>}
      {invalidReference ? <AdminAlert tone="warning">Confira o identificador informado e tente novamente.</AdminAlert> : result.status === "preview" ? <AdminEmpty title="Histórico bancário indisponível na prévia" description="As movimentações aparecem no ambiente conectado." /> : result.status === "unavailable" ? <AdminAlert tone="danger">Não foi possível carregar as movimentações deste recorte.</AdminAlert> : result.rows.length === 0 ? <AdminEmpty title="Nenhum registro encontrado" description="Altere o período ou os identificadores para consultar outro recorte." /> : <AdminTable label={`${MOVEMENT_VIEWS[filters.view].label} de ${filters.month}`}><thead><tr><th scope="col">Operação</th><th scope="col">Data do registro</th><th scope="col">Identificador</th><th scope="col">Valor</th><th scope="col">Detalhe</th></tr></thead><tbody>{result.rows.map((row) => <tr key={row.key}><td><strong>{row.label}</strong></td><td><time dateTime={row.date}>{formatDateTime(row.date)}</time></td><td className="a2-movement-reference">{row.reference}</td><td>{row.value === null ? "—" : formatCents(row.value)}{row.fee !== undefined && row.net !== undefined && <small className="a2-movement-net">Tarifa {formatCents(row.fee)} · líquido {formatCents(row.net)}</small>}</td><td>{row.href && <Link className="a2-movement-row-link" href={row.href}>{row.action}</Link>}</td></tr>)}</tbody></AdminTable>}
      {result.status === "ok" && !invalidReference && <AdminPagination page={filters.page} count={result.count} pageSize={MOVEMENTS_PAGE_SIZE} href={(page) => movementHref({ ...filters, page })} label="Páginas de movimentações" />}
    </AdminPanel>
    <AdminPanel title="Abrir uma compra pelo protocolo" description="Consulte a ficha para ver as baixas internas e os lançamentos da compra.">
      <form className="a2-movement-purchase" method="get"><input type="hidden" name="tipo" value={filters.view} /><input type="hidden" name="mes" value={filters.month} />{filters.reference && <input type="hidden" name="referencia" value={filters.reference} />}<label className="a2-field">Protocolo da compra<input name="protocolo" type="search" maxLength={11} defaultValue={enteredProtocol} placeholder="CP-00000000" required /></label><button className="a2-button is-secondary" type="submit">Buscar compra</button></form>
      {enteredProtocol && <div className="a2-movement-purchase-result">{result.purchaseId ? <Link href={`/operador/solicitacoes/${result.purchaseId}`}>Abrir compra {protocol}</Link> : <p role="status">{!protocol ? "Informe o protocolo completo da compra." : result.protocolError || result.status !== "ok" ? "A consulta da compra está indisponível." : "Nenhuma compra encontrada para este protocolo."}</p>}</div>}
    </AdminPanel>
    <nav className="a2-movement-related" aria-label="Outras ferramentas financeiras"><Link className="a2-button is-secondary" href="/operador/conciliacao?historico=1">Histórico de conferências</Link><Link className="a2-button is-secondary" href={`/operador/fechamento?mes=${filters.month}`}>Fechamento do mês</Link></nav>
  </AdminScreen>;
}
