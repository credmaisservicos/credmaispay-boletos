import { EmptyState } from "@/components/ui/empty-state";
import { TableScroll } from "@/components/ui/data-table";
import Link from "next/link";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { CLOSING_CATEGORIES, readClosingComparisons, type ClosingCategory } from "@/lib/operator/closing-reconciliation";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const PAGE_SIZE = 25;
const STATUS = { match: "Valores iguais", difference: "Diferença de valor", missing: "Sem par comprovado" } as const;
const money = (value: number | null) => value === null ? "—" : formatCents(value);
const signed = (value: number | null) => value !== null && value > 0 ? "+" + formatCents(value) : money(value);

export async function ClosingReconciliation({ month, category, showAll, page }: {
  month: string; category?: string; showAll?: string; page?: string;
}) {
  const section = category && Object.hasOwn(CLOSING_CATEGORIES, category) ? category as ClosingCategory : "recebimentos";
  const all = showAll === "todos";
  const report = await readClosingComparisons(month);
  const href = (target: ClosingCategory, view = all, next = 1) => {
    const query = new URLSearchParams({ mes: month, conferencia: target });
    if (view) query.set("registros", "todos");
    if (next > 1) query.set("pagina_conferencia", String(next));
    return "/operador/fechamento?" + query + "#conferencia";
  };

  return <section className="ob-card scroll-mt-28" aria-labelledby="conferencia">
    <div className="ob-head"><div><h2 id="conferencia">Conferência do mês</h2><p>Compare registros pela referência Asaas. Diferença = valor Asaas menos valor do sistema.</p></div>
      {report.status === "ok" && <a className="button-secondary" href={"/operador/fechamento/exportar?" + new URLSearchParams({ mes: month, tipo: "conferencia" })}>Baixar conferência do mês (CSV)</a>}
    </div>
    {report.status === "preview" ? <p className="ob-quiet">Conferência de movimentações de produção indisponível na demonstração.</p>
      : report.status === "limit" ? <ErrorNote>Este mês excede o limite de conferência. Consulte os históricos para ver os registros.</ErrorNote>
      : report.status === "unavailable" ? <ErrorNote retry>Não foi possível consultar todas as origens da conferência deste mês.</ErrorNote>
      : <ComparisonRecords report={report} section={section} all={all} page={positivePage(page)} href={href} month={month} />}
  </section>;
}

function ComparisonRecords({ report, section, all, page, href, month }: {
  report: Extract<Awaited<ReturnType<typeof readClosingComparisons>>, { status: "ok" }>;
  section: ClosingCategory; all: boolean; page: number; href: (target: ClosingCategory, all?: boolean, next?: number) => string; month: string;
}) {
  const rows = report.rows.filter((row) => row.category === section);
  const differences = rows.filter((row) => row.status === "difference").length;
  const missing = rows.filter((row) => row.status === "missing").length;
  const comparable = rows.filter((row) => row.bank !== null && row.internal !== null);
  const sum = (side: "bank" | "internal" | "difference", records = comparable) => {
    if (!records.length || records.some((row) => row[side] === null)) return null;
    const value = records.reduce((total, row) => total + (row[side] ?? 0), 0);
    return Number.isSafeInteger(value) ? value : null;
  };
  const movementHref = (type: string) => "/operador/movimentacoes?" + new URLSearchParams({ tipo: type, mes: month });
  const filtered = all ? rows : rows.filter((row) => row.status !== "match");
  const current = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  return <>
    <nav className="ob-chips" aria-label="Origens da conferência">
      {Object.entries(CLOSING_CATEGORIES).map(([key, { label }]) => <Link key={key} className={key === section ? "ob-chip is-on" : "ob-chip"} aria-current={key === section ? "page" : undefined} href={href(key as ClosingCategory)}>{label}</Link>)}
    </nav>
    <p className="ob-quiet">{CLOSING_CATEGORIES[section].basis} Horário de Brasília.</p>
    <dl className="fc-comparison">
      <div><dt>Asaas nos pares comparáveis</dt><dd>{money(sum("bank"))}</dd></div>
      <div><dt>Sistema nos pares comparáveis</dt><dd>{money(sum("internal"))}</dd></div>
      <div><dt>Diferença líquida</dt><dd>{signed(sum("difference"))}</dd></div>
    </dl>
    {section === "recebimentos" && <p className="ob-quiet"><Link className="table-link" href={movementHref("recebimentos")}>Total bruto nos recibos Asaas</Link> · {money(sum("bank", rows.filter((row) => row.bankHref)))}. Tarifas nesses recibos · {money(report.receiptFees)}, com uma única origem.</p>}
    {section === "tarifas" && <p className="ob-quiet"><Link className="table-link" href={movementHref("tarifas")}>Total registrado de tarifas de transferência</Link> · {money(sum("internal", rows))}.</p>}
    <div className="inline-actions fc-comparison-controls">
      <strong>{differences} com diferença · {missing} sem par comprovado · {comparable.length} comparáveis</strong>
      <Link className="button-secondary" href={href(section, !all)}>{all ? "Ver apenas diferenças e pendências" : "Ver todos os registros"}</Link>
    </div>
    {visible.length === 0 ? <EmptyState>{rows.length === 0 ? "Sem registros deste tipo no recorte." : "Os registros encontrados neste recorte têm valores iguais."}</EmptyState> :
      <TableScroll label="Conferência do mês" className="fc-scroll"><table className="data-table operator-finance-table" role="table">
        <caption className="sr-only">{CLOSING_CATEGORIES[section].label} · conferência por referência</caption>
        <thead><tr><th scope="col">Referência</th><th scope="col">Asaas</th><th scope="col">Sistema</th><th scope="col">Diferença</th><th scope="col">Conferência</th></tr></thead>
        <tbody>{visible.map((row) => <tr key={row.key}>
          <td className="finance-identity"><strong className="row-title break-all">{row.reference}</strong><small><time dateTime={row.date}>{formatDateTime(row.date)}</time></small></td>
          <td data-label="Asaas">{money(row.bank)}</td><td data-label="Sistema">{money(row.internal)}</td>
          <td data-label="Diferença" className={row.status === "difference" ? "fc-discrepancy" : undefined}>{signed(row.difference)}</td>
          <td className="finance-actions"><strong>{STATUS[row.status]}</strong><small>{row.detail}</small>
            {row.bankHref && <Link className="table-link" href={row.bankHref}>Ver recibo Asaas</Link>}
            {row.internalHref && <Link className="table-link" href={row.internalHref}>{row.category === "recebimentos" ? "Ver baixa" : row.category === "repasses" ? "Ver repasses vinculados" : "Ver tarifa"}</Link>}
          </td>
        </tr>)}</tbody>
      </table></TableScroll>}
    <ListPagination page={current} count={filtered.length} pageSize={PAGE_SIZE} href={(next) => href(section, all, next)} label="Páginas da conferência mensal" />
    <p className="ob-quiet">Os pares se baseiam nas evidências gravadas. Para correções e estornos, <Link className="table-link" href="/operador/conciliacao">consulte a Conciliação</Link>.</p>
  </>;
}

