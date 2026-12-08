import Link from "next/link";
import { Download } from "lucide-react";
import { Suspense } from "react";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { LineChart } from "@/components/charts";
import { ErrorNote } from "@/components/ui";
import { CsvButton } from "@/components/operator/csv-button";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadPortfolioReport, PROVISION_LABELS, provisionPercent, readPortfolioFilter } from "@/lib/operator/portfolio-report";
import { isPreviewMode } from "@/lib/preview/client";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { REPORT_PERIODS, numericRows, reportPeriod, type AgingRow, type MonthRow } from "@/lib/queries/reports";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents, formatDateTime, formatDay, formatMonth } from "@/lib/ui/labels";
import { ProvisionForm } from "./provision-form";
import { PortfolioRollRate } from "./portfolio-roll-rate";
import "./relatorios.css";

export default async function OperatorReportsPage({ searchParams }: { searchParams: Promise<{ periodo?: string; comparar?: string; loja?: string; segmento?: string; provisao?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const { period, from, to } = reportPeriod(params.periodo);
  const filters = readPortfolioFilter(params);
  const [{ data: monthData, error: monthError }, portfolioReport, { data: stores, error: storesError }, { data: cohortData, error: cohortError }] = await Promise.all([
    client.rpc("financial_report", { p_from: from, p_to: to }),
    loadPortfolioReport(client, filters), loadOperatorStoreOptions(client, "reports"), client.rpc("sales_cohort_report", { p_from: from }),
  ]);
  const canConfigure = operatorCan(membership.operator_role, "admin") && !await isPreviewMode();
  const months = numericRows<MonthRow>(monthData);
  const aging = portfolioReport?.aging ?? [];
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

  const cohorts = ((cohortData ?? []) as { month: string; sales: number; sold_cents: number; cancelled: number; financed_cents: number; paid_cents: number; late_cents: number; late30_cents: number }[])
    .map((row) => ({ month: row.month, sales: Number(row.sales), sold: Number(row.sold_cents), cancelled: Number(row.cancelled), financed: Number(row.financed_cents), paid: Number(row.paid_cents), late: Number(row.late_cents), late30: Number(row.late30_cents) }));
  const provision = portfolioReport?.buckets ?? [];

  // Compare: the previous window with the same number of months, ending the day before this one starts.
  const compare = params.comparar === "1";
  const portfolioParams = { periodo: period.key, ...(compare ? { comparar: "1" } : {}), ...(filters.store ? { loja: filters.store } : {}),
    ...(filters.segment ? { segmento: filters.segment } : {}) };
  const storeMissingFromOptions = filters.store && !(stores ?? []).some(store => store.id === filters.store) ? filters.store : null;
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
      <Link className="ob-chip" href="#roll-rate">Como o atraso evoluiu?</Link>
    </nav>
    <form className="ob-card ob-list-tools" action="/operador/relatorios" aria-label="Filtros do relatório" key={period.key + String(compare)}>
      {filters.store && <input type="hidden" name="loja" value={filters.store} />}
      {filters.segment && <input type="hidden" name="segmento" value={filters.segment} />}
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
      <div className="ob-head"><div><h2 id="carteira">Carteira em aberto por atraso</h2><p>Parcelas de vendas e acordos ativos{portfolioReport && <> · posição em {formatDay(portfolioReport.as_of)} · inadimplência {pct(overdueTotal, portfolio)} da carteira ({formatCents(overdueTotal)} de {formatCents(portfolio)})</>}</p></div></div>
      <form className="ob-list-tools mb-3" action="/operador/relatorios#carteira" aria-label="Filtros da carteira">
        <input type="hidden" name="periodo" value={period.key} />
        {compare && <input type="hidden" name="comparar" value="1" />}
        <label className="ob-list-field">Loja<select name="loja" defaultValue={filters.store ?? ""}>
          <option value="">Todas as lojas</option>{storeMissingFromOptions && <option value={storeMissingFromOptions}>Loja selecionada</option>}
          {(stores ?? []).map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select></label>
        <label className="ob-list-field">Segmento<select name="segmento" defaultValue={filters.segment ?? ""}>
          <option value="">Todos os segmentos</option>{Object.entries(STORE_SEGMENTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <button className="ob-btn is-dark" type="submit">Filtrar carteira</button>
      </form>
      {storesError && <ErrorNote retry>Não foi possível consultar as opções de loja.</ErrorNote>}
      {!filters.valid ? <ErrorNote>Confira os filtros da carteira.</ErrorNote> : !portfolioReport && <ErrorNote retry>Não foi possível carregar a carteira em aberto.</ErrorNote>}
      {portfolioReport && aging.length === 0 && <p className="empty-state">Nenhuma loja neste recorte.</p>}
      {aging.length > 0 && <div className="overflow-x-auto"><table className="data-table min-w-[900px]">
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
      <div className="ob-head"><div><h2 id="provisao">Estimativa de perdas na carteira</h2><p>Percentuais por faixa aplicados às parcelas vencidas em aberto no recorte da carteira. Uso informativo.</p></div></div>
      {params.provisao === "1" && <p className="info-banner" role="status">Percentuais salvos.</p>}
      {!portfolioReport ? <ErrorNote retry>Não foi possível calcular a provisão.</ErrorNote> : <><div className="overflow-x-auto"><table className="data-table min-w-[640px]">
        <thead><tr><th>Faixa de atraso</th><th>Parcelas</th><th>Valor vencido</th><th>Percentual vigente</th><th>Provisão estimada</th></tr></thead>
        <tbody>{provision.map((row) => <tr key={row.bucket}>
          <td className="font-semibold">{PROVISION_LABELS[row.bucket - 1]}</td><td>{row.item_count}</td><td>{formatCents(row.amount_cents)}</td><td>{provisionPercent(row.rate_bps)}</td><td>{formatCents(row.provision_cents)}</td>
        </tr>)}
          <tr className="font-bold"><td>Total</td><td>{provision.reduce((total, row) => total + row.item_count, 0)}</td><td>{formatCents(provision.reduce((total, row) => total + row.amount_cents, 0))}</td><td /><td>{formatCents(provision.reduce((total, row) => total + row.provision_cents, 0))}</td></tr>
        </tbody>
      </table></div>
      {canConfigure && <details className="ob-fold"><summary className="disclosure-button">Editar percentuais da estimativa</summary>
        <div className="ob-fold-content"><ProvisionForm key={portfolioReport.policy.version} version={portfolioReport.policy.version}
          labels={PROVISION_LABELS} rates={portfolioReport.policy.rates_bps} filters={portfolioParams} /></div>
      </details>}
      <details className="ob-fold"><summary className="disclosure-button">Histórico de percentuais</summary><div className="ob-fold-content overflow-x-auto">
        <table className="data-table"><thead><tr><th>Registrado em</th>{PROVISION_LABELS.map(label => <th key={label}>{label}</th>)}</tr></thead>
          <tbody>{portfolioReport.history.map(policy => <tr key={policy.version}><th scope="row">{formatDateTime(policy.changed_at)}</th>
            {policy.rates_bps.map((rate, index) => <td key={index}>{provisionPercent(rate)}</td>)}</tr>)}</tbody>
        </table>
      </div></details>
      </>}
    </section>
    <Suspense fallback={<p className="ob-card" aria-busy="true">Consultando capturas mensais…</p>}><PortfolioRollRate client={client} filters={filters} /></Suspense>
    <p className="page-footnote">Recebimentos entram pela data do pagamento. Antecipações entram pela data em que foram geradas. Carteira em aberto e estimativa usam o saldo registrado nas parcelas e acordos ativos.</p>
    <FinanceTools title="Ferramentas financeiras" items={[
      { label: "Fechamento mensal", description: "Confira o demonstrativo mensal e os Pix efetivamente enviados.", href: "/operador/fechamento" },
      ...(operatorCan(membership.operator_role, "finance") ? [{ label: "Composição dos recebimentos", description: "Veja principal, acréscimo, mora, estornos e custo registrado de bureau.",
        href: `/operador/relatorios/recebimentos?${new URLSearchParams({ de: from, ate: to, ...(filters.store ? { loja: filters.store } : {}), ...(filters.segment ? { segmento: filters.segment } : {}) })}` }] : []),
      { label: "Tesouraria", description: "Consulte entradas, saídas, compromissos e projeções do crediário.", href: "/operador/tesouraria" },
      { label: "Parcelas vencidas", description: "Localize a parcela e confira encargos e registro de pagamento.", href: "/operador/vencidas" },
    ]} />
  </div>;
}
