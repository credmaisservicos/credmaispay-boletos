import Link from "next/link";
import { Banknote, Download, Percent, TrendingUp, Wallet } from "lucide-react";
import { MonthBars } from "@/components/month-bars";
import { ErrorNote, FilterChips, Metric } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { REPORT_PERIODS, numericRows, reportPeriod, type AgingRow, type MonthRow } from "@/lib/queries/reports";
import { formatCents, formatDay, formatMonth } from "@/lib/ui/labels";

/** Fixed standard provision rate per overdue bucket (basis points). Informative estimate, not an accounting rule. */
const PROVISION_BUCKETS = [
  { label: "1–30 dias", min: 1, max: 30, bps: 300 },
  { label: "31–60 dias", min: 31, max: 60, bps: 1000 },
  { label: "61–90 dias", min: 61, max: 90, bps: 3000 },
  { label: "91–180 dias", min: 91, max: 180, bps: 5000 },
  { label: "Mais de 180 dias", min: 181, max: 1_000_000, bps: 10_000 },
];

export default async function OperatorReportsPage({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const { period, from, to } = reportPeriod(params.periodo);
  const [{ data: monthData, error: monthError }, { data: agingData, error: agingError }] = await Promise.all([
    client.rpc("financial_report", { p_from: from, p_to: to }),
    client.rpc("receivables_aging"),
  ]);
  const months = numericRows<MonthRow>(monthData);
  const aging = numericRows<AgingRow>(agingData);
  // Months without any movement are folded into one line so the table shows only what happened.
  const activeMonths = months.filter((row) => Object.entries(row).some(([key, value]) => key.endsWith("_cents") && Number(value) !== 0));
  const quietMonths = months.length - activeMonths.length;
  const sum = (key: keyof MonthRow) => months.reduce((total, row) => total + Number(row[key]), 0);
  const agingSum = (key: keyof AgingRow) => aging.reduce((total, row) => total + Number(row[key]), 0);
  const received = sum("installments_received_cents") + sum("entries_received_cents");
  const late = sum("late_charges_cents"), commission = sum("commission_cents"), fees = sum("fees_received_cents"), revenue = sum("credmais_revenue_cents");
  const overdueTotal = agingSum("d1_30_cents") + agingSum("d31_60_cents") + agingSum("d61_90_cents") + agingSum("d90_plus_cents");
  const portfolio = overdueTotal + agingSum("current_cents");
  const pct = (part: number, total: number) => total ? `${(Math.round(part / total * 1000) / 10).toString().replace(".", ",")}%` : "—";

  // Safra and bad-debt provision are summed in the database (one API request returns at most 1000 rows).
  const [{ data: cohortData, error: cohortError }, { data: bucketData, error: provisionError }] = await Promise.all([
    client.rpc("sales_cohort_report", { p_from: from }),
    client.rpc("overdue_buckets", { p_mins: PROVISION_BUCKETS.map((bucket) => bucket.min), p_maxs: PROVISION_BUCKETS.map((bucket) => bucket.max) }),
  ]);
  const cohorts = ((cohortData ?? []) as { month: string; sales: number; sold_cents: number; cancelled: number; financed_cents: number; paid_cents: number; late_cents: number; late30_cents: number }[])
    .map((row) => ({ month: row.month, sales: Number(row.sales), sold: Number(row.sold_cents), cancelled: Number(row.cancelled), financed: Number(row.financed_cents), paid: Number(row.paid_cents), late: Number(row.late_cents), late30: Number(row.late30_cents) }));
  const bucketByIndex = new Map(((bucketData ?? []) as { bucket: number; item_count: number; amount_cents: number }[]).map((row) => [Number(row.bucket), row]));
  const provision = PROVISION_BUCKETS.map((bucket, index) => {
    const row = bucketByIndex.get(index + 1);
    const amount = Number(row?.amount_cents ?? 0);
    return { ...bucket, count: Number(row?.item_count ?? 0), amount, provision: Math.round(amount * bucket.bps / 10_000) };
  });

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Relatórios financeiros</h1><p>Resultado da CredMaisPay de {formatDay(from)} a {formatDay(to)} e carteira em aberto por faixa de atraso.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/operador/relatorios/atendimentos">Atendimentos</Link><a className="button-secondary" href={`/operador/relatorios/exportar?periodo=${period.key}`}><Download size={14} /> Exportar CSV</a></div></div>
    <FilterChips active={period.key} items={REPORT_PERIODS.map((item) => ({ key: item.key, label: item.label, href: `/operador/relatorios?periodo=${item.key}` }))} />
    {monthError ? <section className="panel mt-3 mb-3" aria-label="Resultado do período indisponível">
      <div className="panel-header"><div><h2>Resultado do período</h2><p>{period.label} · indicadores, gráficos e movimentos mensais</p></div></div>
      <ErrorNote retry>Não foi possível carregar o resultado financeiro deste período.</ErrorNote>
    </section> : <>
    <section className="metric-grid mt-3" aria-label="Resultado do período">
      <Metric label="Recebido de clientes" value={formatCents(received)} note="entradas + parcelas (com encargos)" icon={<Wallet size={16} />} />
      <Metric label="Receita CredMaisPay" value={formatCents(revenue)} note="recebido − repasses + mensalidades" icon={<TrendingUp size={16} />} accent />
      <Metric label="Comissão sobre produtos" value={formatCents(commission)} note={`multa e juros: ${formatCents(late)}`} icon={<Percent size={16} />} />
      <Metric label="Mensalidades e setup" value={formatCents(fees)} note="pagas pelas lojas" icon={<Banknote size={16} />} />
    </section>

    <div className="settings-columns mb-3">
      <section className="panel p-4"><MonthBars title="Receita CredMaisPay por mês" caption="Recebido − repasses + mensalidades" points={months.map((row) => ({ key: row.month, label: formatMonth(row.month).slice(0, 3), value: Math.max(0, Number(row.credmais_revenue_cents)), display: formatCents(Number(row.credmais_revenue_cents)) }))} /></section>
      <section className="panel p-4"><MonthBars title="Recebido de clientes por mês" caption="Parcelas e entradas pagas, com encargos" points={months.map((row) => ({ key: row.month, label: formatMonth(row.month).slice(0, 3), value: Number(row.installments_received_cents) + Number(row.entries_received_cents), display: formatCents(Number(row.installments_received_cents) + Number(row.entries_received_cents)) }))} /></section>
    </div>

    <section className="panel">
      <div className="panel-header"><div><h2>Mês a mês</h2><p>{period.label} · valores por mês de pagamento (repasses pelo mês em que foram gerados){quietMonths ? ` · ${quietMonths} mês(es) sem movimento ocultos` : ""}</p></div></div>
      {activeMonths.length === 0 && <p className="empty-state">Nenhum movimento no período.</p>}
      {activeMonths.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[980px]">
        <thead><tr><th>Mês</th><th>Parcelas recebidas</th><th>Multa e juros</th><th>Entradas</th><th>Repasses gerados</th><th>Comissão</th><th>Mensalidades</th><th>Receita CredMaisPay</th></tr></thead>
        <tbody>{activeMonths.map((row) => <tr key={row.month}>
          <td className="font-semibold capitalize">{formatMonth(row.month)}</td>
          <td>{formatCents(row.installments_received_cents)}</td>
          <td>{formatCents(row.late_charges_cents)}</td>
          <td>{formatCents(row.entries_received_cents)}</td>
          <td className="text-muted">− {formatCents(row.payouts_generated_cents)}</td>
          <td>{formatCents(row.commission_cents)}</td>
          <td>{formatCents(row.fees_received_cents)}</td>
          <td className="font-bold">{formatCents(row.credmais_revenue_cents)}</td>
        </tr>)}
          <tr className="font-bold"><td>Total</td><td>{formatCents(sum("installments_received_cents"))}</td><td>{formatCents(late)}</td><td>{formatCents(sum("entries_received_cents"))}</td><td>− {formatCents(sum("payouts_generated_cents"))}</td><td>{formatCents(commission)}</td><td>{formatCents(fees)}</td><td>{formatCents(revenue)}</td></tr>
        </tbody>
      </table></div>}
    </section>

    </>}

    <section className="panel mb-3">
      <div className="panel-header"><div><h2>Safras de venda</h2><p>Vendas de cada mês e como estão as parcelas hoje · inadimplência = vencido ÷ total das parcelas da safra</p></div></div>
      {cohortError ? <ErrorNote retry>Não foi possível carregar as safras de venda.</ErrorNote> : cohorts.length === 0 ? <p className="empty-state">Nenhuma venda no período.</p> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[860px]">
        <thead><tr><th>Mês da venda</th><th>Vendas</th><th>Vendido</th><th>Parcelas (total)</th><th>Pago</th><th>Vencido hoje</th><th>Mais de 30 dias</th><th>Inadimplência</th></tr></thead>
        <tbody>{cohorts.map((row) => <tr key={row.month}>
          <td className="font-semibold capitalize">{formatMonth(`${row.month}-01`)}</td>
          <td>{row.sales}{row.cancelled ? <small>{row.cancelled} cancelada(s)</small> : null}</td>
          <td>{formatCents(row.sold)}</td><td>{formatCents(row.financed)}</td><td>{formatCents(row.paid)}</td>
          <td className={row.late ? "font-semibold text-[var(--bad)]" : ""}>{formatCents(row.late)}</td>
          <td>{formatCents(row.late30)}</td>
          <td className="font-bold">{row.financed ? `${(Math.round(row.late / row.financed * 1000) / 10).toString().replace(".", ",")}%` : "—"}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>

    <section className="panel">
      <div className="panel-header"><div><h2>Carteira em aberto por atraso</h2><p>Parcelas não pagas de vendas ativas{!agingError && <> · inadimplência {pct(overdueTotal, portfolio)} da carteira ({formatCents(overdueTotal)} de {formatCents(portfolio)})</>}</p></div></div>
      {agingError && <ErrorNote retry>Não foi possível carregar a carteira em aberto.</ErrorNote>}
      {!agingError && aging.length === 0 && <p className="empty-state">Nenhuma parcela em aberto.</p>}
      {!agingError && aging.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[900px]">
        <thead><tr><th>Loja</th><th>A vencer</th><th>1–30 dias</th><th>31–60 dias</th><th>61–90 dias</th><th>Mais de 90</th><th>Inadimplência</th></tr></thead>
        <tbody>{aging.map((row) => {
          const overdue = row.d1_30_cents + row.d31_60_cents + row.d61_90_cents + row.d90_plus_cents;
          return <tr key={row.store_id}>
            <td><Link href={`/operador/lojas/${row.store_id}`} className="row-title">{row.store_name}</Link><small>{row.overdue_count} parcela(s) vencida(s)</small><small className="md:!hidden">Vencido <strong>{formatCents(overdue)}</strong> · inadimplência {pct(overdue, overdue + row.current_cents)}</small></td>
            <td>{formatCents(row.current_cents)}</td><td>{formatCents(row.d1_30_cents)}</td><td>{formatCents(row.d31_60_cents)}</td><td>{formatCents(row.d61_90_cents)}</td>
            <td className={row.d90_plus_cents ? "font-semibold text-[var(--bad)]" : ""}>{formatCents(row.d90_plus_cents)}</td>
            <td className="font-bold">{pct(overdue, overdue + row.current_cents)}</td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>

    <section className="panel mt-3">
      <div className="panel-header"><div><h2>Provisão para devedores duvidosos (estimativa)</h2><p>Informativo · percentuais padrão fixos por faixa de atraso aplicados às parcelas vencidas em aberto (sem as baixadas como perda) · não é lançamento contábil</p></div></div>
      {provisionError ? <ErrorNote retry>Não foi possível calcular a provisão.</ErrorNote> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[640px]">
        <thead><tr><th>Faixa de atraso</th><th>Parcelas</th><th>Valor vencido</th><th>Percentual padrão</th><th>Provisão estimada</th></tr></thead>
        <tbody>{provision.map((row) => <tr key={row.label}>
          <td className="font-semibold">{row.label}</td><td>{row.count}</td><td>{formatCents(row.amount)}</td><td>{row.bps / 100}%</td><td>{formatCents(row.provision)}</td>
        </tr>)}
          <tr className="font-bold"><td>Total</td><td>{provision.reduce((total, row) => total + row.count, 0)}</td><td>{formatCents(provision.reduce((total, row) => total + row.amount, 0))}</td><td /><td>{formatCents(provision.reduce((total, row) => total + row.provision, 0))}</td></tr>
        </tbody>
      </table></div>}
    </section>
    <p className="page-footnote">Receita CredMaisPay = valores recebidos dos clientes (entradas e parcelas, com multa e juros) − repasses gerados às lojas + mensalidades e setup pagos. Inclui o acréscimo das parcelas, a comissão sobre o produto e os encargos de atraso. Valores das parcelas em aberto sem encargos.</p>
  </div>;
}
