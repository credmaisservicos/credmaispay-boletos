import Link from "next/link";
import { AdminAlert, AdminBadge, AdminEmpty, AdminMetric, AdminMetrics, AdminPanel, AdminPagination, AdminTable } from "@/components/operator/admin-ui";
import { CLOSING_CATEGORIES, readClosingComparisons, type ClosingCategory } from "@/lib/operator/closing-reconciliation";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const PAGE_SIZE = 25;
const STATUS = { match: "Valores iguais", difference: "Diferença", missing: "Sem par comprovado" } as const;
const money = (value: number | null) => value === null ? "—" : formatCents(value);
const signed = (value: number | null) => value !== null && value > 0 ? `+${formatCents(value)}` : money(value);

export async function ClosingReconciliation({ month, category, showAll, page }: { month: string; category?: string; showAll?: string; page?: string }) {
  const section = category && Object.hasOwn(CLOSING_CATEGORIES, category) ? category as ClosingCategory : "recebimentos";
  const all = showAll === "todos";
  const report = await readClosingComparisons(month);
  const href = (target: ClosingCategory, view = all, next = 1) => {
    const query = new URLSearchParams({ mes: month, conferencia: target });
    if (view) query.set("registros", "todos");
    if (next > 1) query.set("pagina_conferencia", String(next));
    return `/operador/fechamento?${query}#conferencia`;
  };
  return <AdminPanel title="Conferência do mês" description="Compare as referências do Asaas com os registros do sistema. Diferença = Asaas menos sistema." className="a2-scroll-anchor" >
    <div id="conferencia" />
    {report.status === "preview" ? <AdminAlert tone="info">A conferência das movimentações de produção não aparece na demonstração.</AdminAlert>
      : report.status === "limit" ? <AdminAlert tone="warning">Este mês excede o limite de conferência. Consulte os históricos para ver os registros.</AdminAlert>
        : report.status === "unavailable" ? <AdminAlert tone="danger">Não foi possível consultar todas as origens da conferência.</AdminAlert>
          : <ComparisonRecords report={report} section={section} all={all} page={positivePage(page)} href={href} month={month} />}
  </AdminPanel>;
}

function positivePage(value?: string) { return value && /^\d{1,5}$/.test(value) ? Math.max(1, Number(value)) : 1; }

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
  const movementHref = (type: string) => `/operador/movimentacoes?${new URLSearchParams({ tipo: type, mes: month })}`;
  const filtered = all ? rows : rows.filter((row) => row.status !== "match");
  const current = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  return <>
    <nav className="a2-filter-links" aria-label="Origem da conferência">{Object.entries(CLOSING_CATEGORIES).map(([key, item]) => <Link key={key} aria-current={key === section ? "page" : undefined} href={href(key as ClosingCategory)}>{item.label}</Link>)}</nav>
    <p className="a2-muted">{CLOSING_CATEGORIES[section].basis} Todos os horários usam Brasília.</p>
    <AdminMetrics><AdminMetric label="Asaas · pares comparáveis" value={money(sum("bank"))} /><AdminMetric label="Sistema · pares comparáveis" value={money(sum("internal"))} /><AdminMetric label="Diferença líquida" value={signed(sum("difference"))} /></AdminMetrics>
    {section === "recebimentos" && <AdminAlert tone="info"><Link className="a2-text-link" href={movementHref("recebimentos")}>Total bruto nos recibos Asaas</Link>: {money(sum("bank", rows.filter((row) => row.bankHref)))}. Tarifas nesses recibos: {money(report.receiptFees)}, contabilizadas uma vez.</AdminAlert>}
    {section === "tarifas" && <AdminAlert tone="info"><Link className="a2-text-link" href={movementHref("tarifas")}>Total registrado de tarifas de transferência</Link>: {money(sum("internal", rows))}.</AdminAlert>}
    <div className="a2-inline-summary"><strong>{differences} com diferença · {missing} sem par · {comparable.length} comparáveis</strong><Link className="a2-button" href={href(section, !all)}>{all ? "Mostrar pendências" : "Mostrar todos"}</Link>
      {report.status === "ok" && <a className="a2-button is-secondary" href={`/operador/fechamento/exportar?${new URLSearchParams({ mes: month, tipo: "conferencia" })}`}>Baixar conferência CSV</a>}</div>
    {visible.length === 0 ? <AdminEmpty title={rows.length === 0 ? "Sem registros deste tipo neste mês" : "Todos os valores conferem"} description={rows.length > 0 ? "Não há diferenças nem pendências para mostrar." : undefined} /> : <AdminTable label="Conferência mensal por referência"><thead><tr><th>Referência</th><th>Asaas</th><th>Sistema</th><th>Diferença</th><th>Situação e origem</th></tr></thead><tbody>{visible.map((row) => <tr key={row.key}>
      <td><strong>{row.reference}</strong><small>{formatDateTime(row.date)}</small></td><td>{money(row.bank)}</td><td>{money(row.internal)}</td><td>{signed(row.difference)}</td>
      <td><AdminBadge tone={row.status === "match" ? "success" : row.status === "difference" ? "warning" : "neutral"}>{STATUS[row.status]}</AdminBadge><small>{row.detail}</small>{row.bankHref && <Link className="a2-text-link" href={row.bankHref}>Ver recibo Asaas</Link>}{row.internalHref && <Link className="a2-text-link" href={row.internalHref}>{row.category === "recebimentos" ? "Ver baixa" : row.category === "repasses" ? "Ver repasses vinculados" : "Ver tarifa"}</Link>}</td>
    </tr>)}</tbody></AdminTable>}
    <AdminPagination page={current} count={filtered.length} pageSize={PAGE_SIZE} href={(next) => href(section, all, next)} label="Páginas da conferência mensal" />
    <p className="a2-muted">Os pares usam as evidências registradas. Para correções e estornos, consulte a <Link className="a2-text-link" href="/operador/conciliacao">Conciliação</Link>.</p>
  </>;
}
