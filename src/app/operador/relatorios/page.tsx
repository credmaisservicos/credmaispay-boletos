import Link from "next/link";
import { Banknote, Download, Percent, TrendingUp, Wallet } from "lucide-react";
import { MonthBars } from "@/components/month-bars";
import { ErrorNote, FilterChips, Metric } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { REPORT_PERIODS, numericRows, reportPeriod, type AgingRow, type MonthRow } from "@/lib/queries/reports";
import { formatCents, formatDay, formatMonth, todayInBrazil } from "@/lib/ui/labels";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";

/** Fixed standard provision rate per overdue bucket (basis points). Informative estimate, not an accounting rule. */
const PROVISION_BUCKETS = [
  { label: "1–30 dias", min: 1, max: 30, bps: 300 },
  { label: "31–60 dias", min: 31, max: 60, bps: 1000 },
  { label: "61–90 dias", min: 61, max: 90, bps: 3000 },
  { label: "91–180 dias", min: 91, max: 180, bps: 5000 },
  { label: "Mais de 180 dias", min: 181, max: Infinity, bps: 10_000 },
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

  // Safra: each month of sale and how its installments are doing today.
  const today = todayInBrazil();
  const { data: cohortSales } = await selectAllPages<{ id: string; created_at: string; sale_amount_cents: number; status: string }>((start, end) => client.from("sales").select("id, created_at, sale_amount_cents, status").gte("created_at", `${from}T00:00:00-03:00`).order("id").range(start, end));
  const { data: cohortInstallments } = await selectByIds<{ sale_id: string; amount_cents: number; status: string; due_on: string }>(client, "installments", "sale_id, amount_cents, status, due_on", (cohortSales ?? []).map((row) => row.id), "sale_id");
  const saleMonth = new Map((cohortSales ?? []).map((row) => [row.id, new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(row.created_at)).slice(0, 7)]));
  const daysLate = (due: string) => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 86_400_000);
  const cohorts = [...(cohortSales ?? []).reduce((map, sale) => {
    const key = saleMonth.get(sale.id)!;
    const row = map.get(key) ?? { month: key, sales: 0, sold: 0, financed: 0, paid: 0, late: 0, late30: 0, cancelled: 0 };
    row.sales += 1; row.sold += Number(sale.sale_amount_cents); if (sale.status === "cancelled") row.cancelled += 1;
    return map.set(key, row);
  }, new Map<string, { month: string; sales: number; sold: number; financed: number; paid: number; late: number; late30: number; cancelled: number }>()).values()];
  const cohortByMonth = new Map(cohorts.map((row) => [row.month, row]));
  for (const item of cohortInstallments) {
    const row = cohortByMonth.get(saleMonth.get(item.sale_id) ?? "");
    if (!row || item.status === "cancelled") continue;
    row.financed += Number(item.amount_cents);
    if (item.status === "paid") row.paid += Number(item.amount_cents);
    else if (item.due_on < today) { row.late += Number(item.amount_cents); if (daysLate(item.due_on) > 30) row.late30 += Number(item.amount_cents); }
  }
  cohorts.sort((a, b) => b.month.localeCompare(a.month));

  // Bad-debt provision (informative): open overdue installments by days late, paged by what the API actually returns (max_rows).
  const overdueOpen: { amount_cents: number; due_on: string }[] = [];
  let provisionError = false;
  for (let offset = 0; offset < 50_000;) {
    const { data, error } = await client.from("installments").select("id, amount_cents, due_on").lt("due_on", today).not("status", "in", "(paid,cancelled)").is("written_off_at", null).order("id").range(offset, offset + 999);
    if (error) { provisionError = true; break; }
    if (!data?.length) break;
    overdueOpen.push(...data);
    offset += data.length;
  }
  const provision = PROVISION_BUCKETS.map((bucket) => {
    const items = overdueOpen.filter((item) => { const days = daysLate(item.due_on); return days >= bucket.min && days <= bucket.max; });
    const amount = items.reduce((total, item) => total + Number(item.amount_cents), 0);
    return { ...bucket, count: items.length, amount, provision: Math.round(amount * bucket.bps / 10_000) };
  });

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Relatórios financeiros</h1><p>Resultado da CredMaisPay de {formatDay(from)} a {formatDay(to)} e carteira em aberto por faixa de atraso.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/operador/relatorios/atendimentos">Atendimentos</Link><a className="button-secondary" href={`/operador/relatorios/exportar?periodo=${period.key}`}><Download size={14} /> Exportar CSV</a></div></div>
    <FilterChips active={period.key} items={REPORT_PERIODS.map((item) => ({ key: item.key, label: item.label, href: `/operador/relatorios?periodo=${item.key}` }))} />
    {(monthError || agingError) && <ErrorNote>Não foi possível carregar os relatórios.</ErrorNote>}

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

    <section className="panel mb-3">
      <div className="panel-header"><div><h2>Safras de venda</h2><p>Vendas de cada mês e como estão as parcelas hoje · inadimplência = vencido ÷ total das parcelas da safra</p></div></div>
      {cohorts.length === 0 ? <p className="empty-state">Nenhuma venda no período.</p> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[860px]">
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
      <div className="panel-header"><div><h2>Carteira em aberto por atraso</h2><p>Parcelas não pagas de vendas ativas · inadimplência {pct(overdueTotal, portfolio)} da carteira ({formatCents(overdueTotal)} de {formatCents(portfolio)})</p></div></div>
      {!agingError && aging.length === 0 && <p className="empty-state">Nenhuma parcela em aberto.</p>}
      {aging.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[900px]">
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
      {provisionError ? <ErrorNote>Não foi possível calcular a provisão.</ErrorNote> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[640px]">
        <thead><tr><th>Faixa de atraso</th><th>Parcelas</th><th>Valor vencido</th><th>Percentual padrão</th><th>Provisão estimada</th></tr></thead>
        <tbody>{provision.map((row) => <tr key={row.label}>
          <td className="font-semibold">{row.label}</td><td>{row.count}</td><td>{formatCents(row.amount)}</td><td>{row.bps / 100}%</td><td>{formatCents(row.provision)}</td>
        </tr>)}
          <tr className="font-bold"><td>Total</td><td>{overdueOpen.length}</td><td>{formatCents(provision.reduce((total, row) => total + row.amount, 0))}</td><td /><td>{formatCents(provision.reduce((total, row) => total + row.provision, 0))}</td></tr>
        </tbody>
      </table></div>}
    </section>
    <p className="page-footnote">Receita CredMaisPay = valores recebidos dos clientes (entradas e parcelas, com multa e juros) − repasses gerados às lojas + mensalidades e setup pagos. Inclui o acréscimo das parcelas, a comissão sobre o produto e os encargos de atraso. Valores das parcelas em aberto sem encargos.</p>
  </div>;
}
