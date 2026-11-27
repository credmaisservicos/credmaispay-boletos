import Link from "next/link";
import { Download } from "lucide-react";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { LineChart } from "@/components/charts";
import { ErrorNote } from "@/components/ui";
import { CsvButton } from "@/components/operator/csv-button";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { REPORT_PERIODS, numericRows, reportPeriod, type AgingRow, type MonthRow } from "@/lib/queries/reports";
import { formatCents, formatDay, formatMonth } from "@/lib/ui/labels";
import "./relatorios.css";

/** Fixed standard provision rate per overdue bucket (basis points). Informative estimate, not an accounting rule. */
const PROVISION_BUCKETS = [
  { label: "1–30 dias", min: 1, max: 30, bps: 300 },
  { label: "31–60 dias", min: 31, max: 60, bps: 1000 },
  { label: "61–90 dias", min: 61, max: 90, bps: 3000 },
  { label: "91–180 dias", min: 91, max: 180, bps: 5000 },
  { label: "Mais de 180 dias", min: 181, max: 1_000_000, bps: 10_000 },
];

export default async function OperatorReportsPage({ searchParams }: { searchParams: Promise<{ periodo?: string; comparar?: string }> }) {
  const { client, membership } = await requireOperator();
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

  // Compare: the previous window with the same number of months, ending the day before this one starts.
  const compare = params.comparar === "1";
  const previousFrom = new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1 - period.months, 1)).toISOString().slice(0, 10);
  const previousTo = new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const { data: previousData, error: previousError } = compare ? await client.rpc("financial_report", { p_from: previousFrom, p_to: previousTo }) : { data: null, error: null };
  const previousMonths = numericRows<MonthRow>(previousData);
  const previousSum = (key: keyof MonthRow) => previousMonths.reduce((total, row) => total + Number(row[key]), 0);
  const previousReceived = previousSum("installments_received_cents") + previousSum("entries_received_cents");
  const compareOn = compare && !previousError;
  const delta = (now: number, before: number) => !compareOn ? "" : before === 0 && now === 0 ? "sem movimento nos dois períodos" : `${now >= before ? "+" : "−"}${formatCents(Math.abs(now - before))} vs. período anterior`;
  const cashSeries = months.map((row, index) => {
    const before = previousMonths[index];
    return { key: row.month, label: formatMonth(row.month).slice(0, 3), value: Number(row.credmais_revenue_cents), display: formatCents(Number(row.credmais_revenue_cents)), ...(compareOn && before ? { compare: Number(before.credmais_revenue_cents), compareDisplay: formatCents(Number(before.credmais_revenue_cents)) } : {}) };
  });
  const csvMoney = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

  return <div className="page-content ob-page rp-page">
    <FinanceHeading title="Relatórios financeiros" description="Compare resultados por período e confira os recebíveis em aberto." backHref="/operador/financeiro">
      <Link className="ob-btn" href="/operador/relatorios/montar">Montar relatório</Link>
      <Link className="ob-btn" href="/operador/relatorios/atendimentos">Atendimentos</Link>
      {!monthError && operatorCan(membership.operator_role, "finance") && <a className="ob-btn is-dark" href={`/operador/relatorios/exportar?periodo=${period.key}`}><Download size={14} aria-hidden="true" /> Exportar CSV</a>}
    </FinanceHeading>
    <nav className="ob-chips" aria-label="Perguntas do relatório">
      <Link className="ob-chip" href="#rp-main-title">Qual foi o resultado?</Link>
      <Link className="ob-chip" href="#carteira">Quanto falta receber?</Link>
      <Link className="ob-chip" href="#provisao">Qual é a perda estimada?</Link>
    </nav>
    <form className="ob-card ob-list-tools" action="/operador/relatorios" aria-label="Filtros do relatório" key={period.key + String(compare)}>
      <label className="ob-list-field" htmlFor="financial-period">Período
        <select id="financial-period" name="periodo" defaultValue={period.key}>{REPORT_PERIODS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}</select>
      </label>
      <label className="filter-drawer-check"><input type="checkbox" name="comparar" value="1" defaultChecked={compare} /> Comparar com período anterior</label>
      <button className="ob-btn is-dark" type="submit">Aplicar</button>
    </form>
    <p className="ob-list-meta">{formatDay(from)} a {formatDay(to)} · horário de Brasília</p>
    {compare && previousError && <ErrorNote retry>Não foi possível carregar o período anterior para comparar.</ErrorNote>}
    {monthError ? <section className="ob-card" aria-label="Resultado do período indisponível">
      <div className="ob-head"><div><h2 id="rp-main-title">Resultado do período</h2><p>{period.label} · indicadores, gráficos e movimentos mensais</p></div></div>
      <ErrorNote retry>Não foi possível carregar o resultado financeiro deste período.</ErrorNote>
    </section> : <>
    <FinanceSummary label={`Resultado de ${formatDay(from)} a ${formatDay(to)}`} metrics={[
      { label: "Recebido de clientes", value: formatCents(received), detail: delta(received, previousReceived) || "Entradas, parcelas e acordos com encargos" },
      { label: "Comissão nas antecipações", value: formatCents(commission), detail: delta(commission, previousSum("commission_cents")) || `Multa e juros recebidos: ${formatCents(late)}` },
      { label: "Mensalidades e adesões", value: formatCents(fees), detail: delta(fees, previousSum("fees_received_cents")) || "Pagas pelas lojas no período" },
      { label: "Antecipações geradas", value: formatCents(sum("payouts_generated_cents")), detail: delta(sum("payouts_generated_cents"), previousSum("payouts_generated_cents")) || "Pela data de criação do repasse" },
    ]} />
    <section className="ob-card rp-main om-rise" aria-labelledby="rp-main-title">
      <div className="ob-head"><div><h2 id="rp-main-title">Resultado bruto por mês</h2><p>{period.label} · recebido dos clientes − antecipações geradas + mensalidades e adesões pagas{compareOn ? ` · linha tracejada: ${formatDay(previousFrom)} a ${formatDay(previousTo)}` : ""}</p></div>
        <div className="rp-total"><span className="ob-big">{formatCents(revenue)}</span><small>{delta(revenue, previousSum("credmais_revenue_cents"))}</small></div></div>
      <LineChart title="Resultado bruto" points={cashSeries} legend="Período" compareLegend={compareOn ? "Anterior" : undefined} />
    </section>

    <details className="ob-card ob-fold">
      <summary>Recebimentos por mês</summary>
      <LineChart title="Recebido de clientes por mês" caption="Parcelas e entradas pagas, com encargos" points={months.map((row, index) => { const before = previousMonths[index]; return { key: row.month, label: formatMonth(row.month).slice(0, 3), value: Number(row.installments_received_cents) + Number(row.entries_received_cents), display: formatCents(Number(row.installments_received_cents) + Number(row.entries_received_cents)), ...(compareOn && before ? { compare: Number(before.installments_received_cents) + Number(before.entries_received_cents), compareDisplay: formatCents(Number(before.installments_received_cents) + Number(before.entries_received_cents)) } : {}) }; })} legend="Período" compareLegend={compareOn ? "Anterior" : undefined} />
    </details>

    <section className="ob-card">
      <div className="ob-head"><div><h2>Mês a mês</h2><p>{period.label} · valores por mês de pagamento (antecipações pelo mês em que foram geradas){quietMonths ? ` · ${quietMonths} mês(es) sem movimento ocultos` : ""}</p></div>
        <CsvButton filename={`resultado-mensal-${from}-a-${to}.csv`} label="Exportar tabela" className="ob-chip" rows={[["Mês", "Parcelas recebidas (R$)", "Multa e juros (R$)", "Entradas (R$)", "Antecipações geradas (R$)", "Comissão (R$)", "Mensalidades (R$)", "Resultado de caixa (R$)"], ...activeMonths.map((row) => [row.month.slice(0, 7), csvMoney(row.installments_received_cents), csvMoney(row.late_charges_cents), csvMoney(row.entries_received_cents), csvMoney(row.payouts_generated_cents), csvMoney(row.commission_cents), csvMoney(row.fees_received_cents), csvMoney(row.credmais_revenue_cents)])]} /></div>
      {activeMonths.length === 0 && <div className="ob-ghost">Nenhum movimento no período. Os meses aparecem aqui com o primeiro pagamento recebido.</div>}
      {activeMonths.length > 0 && <div className="overflow-x-auto"><table className="data-table min-w-[980px]">
        <thead><tr><th>Mês</th><th>Parcelas recebidas</th><th>Multa e juros</th><th>Entradas</th><th>Antecipações geradas</th><th>Comissão</th><th>Mensalidades</th><th>Resultado de caixa (recebido − antecipações + mensalidades)</th></tr></thead>
        <tbody>{activeMonths.map((row) => <tr key={row.month}>
          <td className="font-semibold first-letter:uppercase">{formatMonth(row.month)}</td>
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

    <details className="ob-card"><summary>Safras de venda</summary>
      <p className="ob-quiet">Inadimplência da safra = parcelas vencidas hoje ÷ valor total das parcelas das vendas do mês.</p>
      <Link href="/operador/safra" className="ob-chip">Abrir mapa de safras por loja</Link>
      {cohortError ? <ErrorNote retry>Não foi possível carregar as safras de venda.</ErrorNote> : cohorts.length === 0 ? <p className="empty-state">Nenhuma venda no período.</p> : <div className="overflow-x-auto"><table className="data-table min-w-[860px]">
        <thead><tr><th>Mês da venda</th><th>Vendas</th><th>Vendido</th><th>Parcelas (total)</th><th>Pago</th><th>Vencido hoje</th><th>Mais de 30 dias</th><th>Inadimplência</th></tr></thead>
        <tbody>{cohorts.map((row) => <tr key={row.month}>
          <td className="font-semibold first-letter:uppercase">{formatMonth(`${row.month}-01`)}</td>
          <td>{row.sales}{row.cancelled ? <small>{row.cancelled} cancelada(s)</small> : null}</td>
          <td>{formatCents(row.sold)}</td><td>{formatCents(row.financed)}</td><td>{formatCents(row.paid)}</td>
          <td className={row.late ? "font-semibold text-[var(--bad)]" : ""}>{formatCents(row.late)}</td>
          <td>{formatCents(row.late30)}</td>
          <td className="font-bold">{row.financed ? `${(Math.round(row.late / row.financed * 1000) / 10).toString().replace(".", ",")}%` : "—"}</td>
        </tr>)}</tbody>
      </table></div>}
    </details>

    <section className="ob-card">
      <div className="ob-head"><div><h2 id="carteira">Carteira em aberto por atraso</h2><p>Posição atual das parcelas não pagas de vendas ativas{!agingError && <> · inadimplência {pct(overdueTotal, portfolio)} da carteira ({formatCents(overdueTotal)} de {formatCents(portfolio)})</>}</p></div></div>
      {agingError && <ErrorNote retry>Não foi possível carregar a carteira em aberto.</ErrorNote>}
      {!agingError && aging.length === 0 && <p className="empty-state">Nenhuma parcela em aberto.</p>}
      {!agingError && aging.length > 0 && <div className="overflow-x-auto"><table className="data-table min-w-[900px]">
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

    <section className="ob-card">
      <div className="ob-head"><div><h2 id="provisao">Estimativa de perdas na carteira</h2><p>Percentuais fixos por faixa de atraso aplicados às parcelas vencidas em aberto, excluídas as baixadas como perda. Uso informativo.</p></div></div>
      {provisionError ? <ErrorNote retry>Não foi possível calcular a provisão.</ErrorNote> : <div className="overflow-x-auto"><table className="data-table min-w-[640px]">
        <thead><tr><th>Faixa de atraso</th><th>Parcelas</th><th>Valor vencido</th><th>Percentual padrão</th><th>Provisão estimada</th></tr></thead>
        <tbody>{provision.map((row) => <tr key={row.label}>
          <td className="font-semibold">{row.label}</td><td>{row.count}</td><td>{formatCents(row.amount)}</td><td>{row.bps / 100}%</td><td>{formatCents(row.provision)}</td>
        </tr>)}
          <tr className="font-bold"><td>Total</td><td>{provision.reduce((total, row) => total + row.count, 0)}</td><td>{formatCents(provision.reduce((total, row) => total + row.amount, 0))}</td><td /><td>{formatCents(provision.reduce((total, row) => total + row.provision, 0))}</td></tr>
        </tbody>
      </table></div>}
    </section>
    <p className="page-footnote">Recebimentos entram pela data do pagamento. Antecipações entram pela data em que foram geradas. Carteira em aberto e estimativa usam a posição atual e o valor original das parcelas.</p>
    <FinanceTools title="Ferramentas financeiras" items={[
      { label: "Fechamento mensal", description: "Confira o demonstrativo mensal e os Pix efetivamente enviados.", href: "/operador/fechamento" },
      { label: "Tesouraria", description: "Consulte saldo no Asaas, compromissos e projeções.", href: "/operador/tesouraria" },
      { label: "Parcelas vencidas", description: "Localize a parcela e confira encargos e registro de pagamento.", href: "/operador/vencidas" },
    ]} />
  </div>;
}
