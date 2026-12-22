import Link from "next/link";
import { Download } from "lucide-react";
import { AdminBadge, AdminEmpty, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { loadPortfolioReport, readPortfolioFilter } from "@/lib/operator/portfolio-report";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { numericRows, reportPeriod, REPORT_PERIODS, type AgingRow, type MonthRow } from "@/lib/queries/reports";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents, formatMonth } from "@/lib/ui/labels";
import { ProtoCard, ProtoHead, ProtoMetric } from "@/components/op/proto-primitives";

import "./operator-reports.css";

type ReportPoint = { key: string; label: string; value: number; display: string; compare?: number; compareDisplay?: string };

function ReportLineChart({
  title,
  caption = "Financeiro",
  points,
  compareOn = false,
}: {
  title: string;
  caption?: string;
  points: ReportPoint[];
  compareOn?: boolean;
}) {
  const width = 680;
  const height = 190;
  const values = points.flatMap((point) => [point.value, point.compare ?? point.value]);
  const min = Math.min(...values, 0) * 1.12;
  const max = Math.max(...values, 0) * 1.12;
  const range = max - min || 1;
  const x = (index: number) => (points.length > 1 ? (index * width) / (points.length - 1) : width / 2);
  const y = (value: number) => height - ((value - min) / range) * height;
  const path = (pick: (point: ReportPoint) => number) =>
    points.map((point, index) => `${index ? "L" : "M"}${x(index).toFixed(1)} ${y(pick(point)).toFixed(1)}`).join(" ");
  const hasCompare = compareOn && points.some((point) => point.compare !== undefined);
  return (
    <figure className="a2-report-chart" aria-label={title}>
      <figcaption>
        <div>
          <strong>{title}</strong>
          {caption && <span>{caption}</span>}
        </div>
        <div className="a2-chart-legend">
          <AdminBadge tone="info">Período</AdminBadge>
          {hasCompare && <AdminBadge>Anterior</AdminBadge>}
        </div>
      </figcaption>
      {points.length < 2 ? (
        <AdminEmpty title="Sem meses suficientes para o gráfico" />
      ) : (
        <>
          <div className="a2-chart-plot">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`${title}: ${points.map((point) => `${point.label} ${point.display}`).join(", ")}`}
            >
              {[0.25, 0.5, 0.75].map((step) => (
                <line key={step} x1="0" x2={width} y1={height * step} y2={height * step} className="a2-chart-grid" />
              ))}
              {min < 0 && <line x1="0" x2={width} y1={y(0)} y2={y(0)} className="a2-chart-zero" />}
              {hasCompare && <path d={path((point) => point.compare ?? 0)} className="a2-chart-compare" />}
              <path d={`${path((point) => point.value)} L${width} ${y(0)} L0 ${y(0)} Z`} className="a2-chart-area" />
              <path d={path((point) => point.value)} className="a2-chart-line" />
              {points.map((point, index) => (
                <circle key={point.key} cx={x(index)} cy={y(point.value)} r="4" className="a2-chart-point">
                  <title>{`${point.label}: ${point.display}${point.compareDisplay ? `; anterior: ${point.compareDisplay}` : ""}`}</title>
                </circle>
              ))}
            </svg>
          </div>
          <div className="a2-chart-labels" aria-hidden="true">
            {points.map((point, index) => (
              <span key={point.key} className={index === points.length - 1 ? "is-current" : undefined}>
                {point.label}
              </span>
            ))}
          </div>
        </>
      )}
    </figure>
  );
}

export default async function OperatorReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; comparar?: string; loja?: string; segmento?: string; provisao?: string }>;
}) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const { period, from, to } = reportPeriod(params.periodo);
  const filters = readPortfolioFilter(params);
  const [{ data: monthData }, portfolioReport, { data: cohortData }, { data: stores }] = await Promise.all([
    client.rpc("financial_report", { p_from: from, p_to: to }),
    loadPortfolioReport(client, filters),
    client.rpc("sales_cohort_report", { p_from: from }),
    loadOperatorStoreOptions(client),
  ]);
  const months = numericRows<MonthRow>(monthData);
  const aging = portfolioReport?.aging ?? [];
  const sum = (key: keyof MonthRow) => months.reduce((total, row) => total + Number(row[key]), 0);
  const agingSum = (key: keyof AgingRow) => aging.reduce((total, row) => total + Number(row[key]), 0);
  const received = sum("installments_received_cents") + sum("entries_received_cents");
  const fees = sum("fees_received_cents"),
    revenue = sum("credmais_revenue_cents");
  const overdueTotal = agingSum("d1_30_cents") + agingSum("d31_60_cents") + agingSum("d61_90_cents") + agingSum("d90_plus_cents");
  const portfolio = overdueTotal + agingSum("current_cents");
  const pct = (part: number, total: number) => (total ? `${(Math.round((part / total) * 1000) / 10).toString().replace(".", ",")}%` : "—");
  const cohorts = (
    (cohortData ?? []) as {
      month: string;
      sales: number;
      sold_cents: number;
      cancelled: number;
      financed_cents: number;
      paid_cents: number;
      late_cents: number;
      late30_cents: number;
    }[]
  ).map((row) => ({
    month: row.month,
    sales: Number(row.sales),
    sold: Number(row.sold_cents),
    cancelled: Number(row.cancelled),
    financed: Number(row.financed_cents),
    paid: Number(row.paid_cents),
    late: Number(row.late_cents),
    late30: Number(row.late30_cents),
  }));
  const compare = params.comparar === "1";
  const previousFrom = new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1 - period.months, 1))
    .toISOString()
    .slice(0, 10);
  const previousTo = new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const { data: previousData, error: previousError } = compare
    ? await client.rpc("financial_report", { p_from: previousFrom, p_to: previousTo })
    : { data: null, error: null };
  const previousMonths = numericRows<MonthRow>(previousData);
  const compareOn = compare && !previousError;
  const cashSeries = months.map((row, index) => {
    const before = previousMonths[index];
    return {
      key: row.month,
      label: formatMonth(row.month).slice(0, 3),
      value: Number(row.credmais_revenue_cents),
      display: formatCents(Number(row.credmais_revenue_cents)),
      ...(compareOn && before
        ? { compare: Number(before.credmais_revenue_cents), compareDisplay: formatCents(Number(before.credmais_revenue_cents)) }
        : {}),
    };
  });

  return (
    <AdminScreen>
      <ProtoHead
        title="Financeiro e resultados"
        lede="Financeiro, risco da carteira e atendimento — o retrato do negócio sem montar relatório na mão."
        actions={
          <>
            <Link className="btn" href="/operador/financeiro">
              Financeiro
            </Link>
            <a className="btn" href={`/operador/relatorios/exportar?periodo=${period.key}`}>
              <Download size={14} aria-hidden="true" /> Exportar CSV
            </a>
          </>
        }
      />
      <ProtoCard title="Período e filtros">
        <form className="inline-actions" action="/operador/relatorios">
          <label>
            Período
            <select name="periodo" defaultValue={period.key}>
              {REPORT_PERIODS.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Loja
            <select name="loja" defaultValue={filters.store ?? ""}>
              <option value="">Todas as lojas</option>
              {(stores ?? []).map((store) => (
                <option key={store.id} value={store.id}>
                  {store.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Segmento
            <select name="segmento" defaultValue={filters.segment ?? ""}>
              <option value="">Todos os segmentos</option>
              {Object.entries(STORE_SEGMENTS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input type="checkbox" name="comparar" value="1" defaultChecked={compare} /> Comparar período anterior
          </label>
          <button className="btn btn-primary" type="submit">
            Aplicar filtros
          </button>
        </form>
      </ProtoCard>
      <div className="metrics">
        <ProtoMetric label="Receita no período" value={formatCents(revenue)} note="Comissões, mensalidades e taxas" />
        <ProtoMetric label="Recebido de clientes" value={formatCents(received)} note="Entradas, parcelas e acordos" />
        <ProtoMetric
          label="Carteira em aberto"
          value={formatCents(portfolio)}
          note={`${pct(overdueTotal, portfolio)} vencida`}
          tone="attn"
        />
        <ProtoMetric label="Mensalidades e adesões" value={formatCents(fees)} note="Pagas pelas lojas no período" />
      </div>
      <ProtoCard title="Receita mês a mês" subtitle={period.label}>
        <ReportLineChart title="Resultado bruto" points={cashSeries} compareOn={compareOn} />
      </ProtoCard>
      <ProtoCard title="Safras de venda" subtitle="Inadimplência da safra por mês">
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Mês da venda</th>
                <th>Vendas</th>
                <th>Vendido</th>
                <th>Mais de 30 dias</th>
              </tr>
            </thead>
            <tbody>
              {cohorts.map((row) => (
                <tr key={row.month}>
                  <td className="cell-main">{formatMonth(`${row.month}-01`)}</td>
                  <td>{row.sales}</td>
                  <td>{formatCents(row.sold)}</td>
                  <td>{formatCents(row.late30)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ProtoCard>
    </AdminScreen>
  );
  /* legacy body retained below for the action/query migration
  return <AdminScreen><div className="rede-screen">
    <RedeHead eyebrow="Relatórios · financeiro" title="Relatórios financeiros" description="Compare resultados por período e confira os recebíveis em aberto." actions={<><Link className="btn" href="/operador/financeiro">Financeiro</Link><Link className="btn" href="/operador/relatorios/montar">Montar relatório</Link><Link className="btn" href="/operador/relatorios/atendimentos">Atendimentos</Link>{!monthError && operatorCan(membership.operator_role, "finance") && <a className="btn" href={`/operador/relatorios/exportar?periodo=${period.key}`}><Download size={14} aria-hidden="true" /> Exportar CSV</a>}</>} />
    <nav className="tabs" aria-label="Seções do relatório"><Link className="tab active" href="#rp-main-title">Resultado</Link><Link className="tab" href="#carteira">Carteira em aberto</Link><Link className="tab" href="#provisao">Perda estimada</Link><Link className="tab" href="#roll-rate">Evolução do atraso</Link></nav>
    <AdminPanel title="Período e comparação" description={`${formatDay(from)} a ${formatDay(to)} · horário de Brasília`}><form className="a2-report-filters" action="/operador/relatorios" key={period.key + String(compare)} aria-label="Filtros do relatório">{filters.store && <input type="hidden" name="loja" value={filters.store} />}{filters.segment && <input type="hidden" name="segmento" value={filters.segment} />}<label className="a2-field">Período<select name="periodo" defaultValue={period.key}>{REPORT_PERIODS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}</select></label><label className="a2-check-row"><input type="checkbox" name="comparar" value="1" defaultChecked={compare} /><span>Comparar com período anterior</span></label><button className="a2-button" type="submit">Aplicar</button></form></AdminPanel>
    {compare && previousError && <AdminAlert tone="warning">Não foi possível carregar o período anterior para comparar.</AdminAlert>}
    {monthError ? <AdminPanel title="Resultado do período" description={`${period.label} · indicadores, gráficos e movimentos mensais`}><AdminAlert tone="danger">Não foi possível carregar o resultado financeiro deste período.</AdminAlert></AdminPanel> : <>
      <RedeMetrics><RedeMetric label="Recebido de clientes" value={formatCents(received)} note={delta(received, previousReceived) || "Entradas, parcelas e acordos com encargos"} /><RedeMetric label="Comissão nas antecipações" value={formatCents(commission)} note={delta(commission, previousSum("commission_cents")) || `Multa e juros recebidos: ${formatCents(late)}`} /><RedeMetric label="Mensalidades e adesões" value={formatCents(fees)} note={delta(fees, previousSum("fees_received_cents")) || "Pagas pelas lojas no período"} /><RedeMetric label="Antecipações geradas" value={formatCents(sum("payouts_generated_cents"))} note={delta(sum("payouts_generated_cents"), previousSum("payouts_generated_cents")) || "Pela data de criação do repasse"} /></RedeMetrics>
      <AdminPanel title="Resultado bruto por mês" description={`${period.label} · recebido dos clientes − antecipações geradas + mensalidades e adesões pagas${compareOn ? ` · comparação: ${formatDay(previousFrom)} a ${formatDay(previousTo)}` : ""}`} actions={<div className="a2-report-total"><strong>{formatCents(revenue)}</strong><small>{delta(revenue, previousSum("credmais_revenue_cents"))}</small></div>}><div id="rp-main-title"><ReportLineChart title="Resultado bruto" points={cashSeries} compareOn={compareOn} /></div></AdminPanel>
      <details className="a2-report-disclosure"><summary>Recebimentos por mês</summary><ReportLineChart title="Recebido de clientes por mês" caption="Parcelas e entradas pagas, com encargos" points={receivedSeries} compareOn={compareOn} /></details>
      <AdminPanel title="Mês a mês" description={`${period.label} · valores por mês de pagamento${quietMonths ? ` · ${quietMonths} mês(es) sem movimento ocultos` : ""}`} actions={<AdminCsvButton filename={`resultado-mensal-${from}-a-${to}.csv`} label="Exportar tabela" rows={monthlyCsv} />}>{activeMonths.length === 0 ? <AdminEmpty title="Nenhum movimento no período" description="Os meses aparecem aqui com o primeiro pagamento recebido." /> : <AdminTable label="Resultado mensal"><thead><tr><th>Mês</th><th>Parcelas recebidas</th><th>Multa e juros</th><th>Entradas</th><th>Antecipações geradas</th><th>Comissão</th><th>Mensalidades</th><th>Resultado de caixa</th></tr></thead><tbody>{activeMonths.map((row) => <tr key={row.month}><th scope="row">{formatMonth(row.month)}</th><td>{formatCents(row.installments_received_cents)}</td><td>{formatCents(row.late_charges_cents)}</td><td>{formatCents(row.entries_received_cents)}</td><td>− {formatCents(row.payouts_generated_cents)}</td><td>{formatCents(row.commission_cents)}</td><td>{formatCents(row.fees_received_cents)}</td><td><strong>{formatCents(row.credmais_revenue_cents)}</strong></td></tr>)}<tr><th>Total</th><td>{formatCents(sum("installments_received_cents"))}</td><td>{formatCents(late)}</td><td>{formatCents(sum("entries_received_cents"))}</td><td>− {formatCents(sum("payouts_generated_cents"))}</td><td>{formatCents(commission)}</td><td>{formatCents(fees)}</td><td><strong>{formatCents(revenue)}</strong></td></tr></tbody></AdminTable>}</AdminPanel>
    </>}
    <AdminPanel title="Safras de venda" description="Inadimplência da safra = parcelas vencidas hoje ÷ valor total das parcelas das vendas do mês." actions={<Link className="a2-button is-secondary" href="/operador/safra">Abrir mapa de safras</Link>}>{cohortError ? <AdminAlert tone="warning">Não foi possível carregar as safras de venda.</AdminAlert> : cohorts.length === 0 ? <AdminEmpty title="Nenhuma venda no período" /> : <AdminTable label="Safras de venda"><thead><tr><th>Mês da venda</th><th>Vendas</th><th>Vendido</th><th>Parcelas</th><th>Pago</th><th>Vencido hoje</th><th>Mais de 30 dias</th><th>Inadimplência</th></tr></thead><tbody>{cohorts.map((row) => <tr key={row.month}><th scope="row">{formatMonth(`${row.month}-01`)}</th><td>{row.sales}{row.cancelled ? <small>{row.cancelled} cancelada(s)</small> : null}</td><td>{formatCents(row.sold)}</td><td>{formatCents(row.financed)}</td><td>{formatCents(row.paid)}</td><td>{formatCents(row.late)}</td><td>{formatCents(row.late30)}</td><td><strong>{row.financed ? `${(Math.round(row.late / row.financed * 1000) / 10).toString().replace(".", ",")}%` : "—"}</strong></td></tr>)}</tbody></AdminTable>}</AdminPanel>
    <AdminPanel title="Carteira em aberto por atraso" description={`Parcelas de vendas e acordos ativos${portfolioReport ? ` · posição em ${formatDay(portfolioReport.as_of)} · inadimplência ${pct(overdueTotal, portfolio)} da carteira` : ""}`}><form className="a2-report-filters" action="/operador/relatorios#carteira" aria-label="Filtros da carteira"><input type="hidden" name="periodo" value={period.key} />{compare && <input type="hidden" name="comparar" value="1" />}<label className="a2-field">Loja<select name="loja" defaultValue={filters.store ?? ""}><option value="">Todas as lojas</option>{storeMissingFromOptions && <option value={storeMissingFromOptions}>Loja selecionada</option>}{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label><label className="a2-field">Segmento<select name="segmento" defaultValue={filters.segment ?? ""}><option value="">Todos os segmentos</option>{Object.entries(STORE_SEGMENTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><button className="a2-button" type="submit">Filtrar carteira</button></form>{storesError && <AdminAlert tone="warning">Não foi possível consultar as opções de loja.</AdminAlert>}{!filters.valid ? <AdminAlert tone="danger">Confira os filtros da carteira.</AdminAlert> : !portfolioReport ? <AdminAlert tone="warning">Não foi possível carregar a carteira em aberto.</AdminAlert> : aging.length === 0 ? <AdminEmpty title="Nenhuma loja neste recorte" /> : <AdminTable label="Carteira em aberto por atraso"><thead><tr><th>Loja</th><th>A vencer</th><th>1–30 dias</th><th>31–60 dias</th><th>61–90 dias</th><th>Mais de 90</th><th>Inadimplência</th></tr></thead><tbody>{aging.map((row) => { const overdue = row.d1_30_cents + row.d31_60_cents + row.d61_90_cents + row.d90_plus_cents; return <tr key={row.store_id}><th scope="row"><Link href={`/operador/lojas/${row.store_id}`}>{row.store_name}</Link><small>{row.overdue_count} parcela(s) vencida(s)</small></th><td>{formatCents(row.current_cents)}</td><td>{formatCents(row.d1_30_cents)}</td><td>{formatCents(row.d31_60_cents)}</td><td>{formatCents(row.d61_90_cents)}</td><td>{formatCents(row.d90_plus_cents)}</td><td><strong>{pct(overdue, overdue + row.current_cents)}</strong></td></tr>; })}</tbody></AdminTable>}</AdminPanel>
    <AdminPanel title="Estimativa de perdas na carteira" description="Percentuais por faixa aplicados às parcelas vencidas em aberto no recorte da carteira. Uso informativo." actions={params.provisao === "1" && <AdminBadge tone="success">Percentuais salvos</AdminBadge>}>{!portfolioReport ? <AdminAlert tone="warning">Não foi possível calcular a provisão.</AdminAlert> : <><AdminTable label="Estimativa de perdas"><thead><tr><th>Faixa de atraso</th><th>Parcelas</th><th>Valor vencido</th><th>Percentual vigente</th><th>Provisão estimada</th></tr></thead><tbody>{provision.map((row) => <tr key={row.bucket}><th scope="row">{PROVISION_LABELS[row.bucket - 1]}</th><td>{row.item_count}</td><td>{formatCents(row.amount_cents)}</td><td>{provisionPercent(row.rate_bps)}</td><td>{formatCents(row.provision_cents)}</td></tr>)}<tr><th>Total</th><td>{provision.reduce((total, row) => total + row.item_count, 0)}</td><td>{formatCents(provision.reduce((total, row) => total + row.amount_cents, 0))}</td><td>—</td><td>{formatCents(provision.reduce((total, row) => total + row.provision_cents, 0))}</td></tr></tbody></AdminTable>{canConfigure && <details className="a2-report-disclosure"><summary>Editar percentuais da estimativa</summary><div className="a2-provision-editor"><ProvisionForm key={portfolioReport.policy.version} version={portfolioReport.policy.version} labels={PROVISION_LABELS} rates={portfolioReport.policy.rates_bps} filters={portfolioParams} /></div></details>}<details className="a2-report-disclosure"><summary>Histórico de percentuais</summary><AdminTable label="Histórico de percentuais"><thead><tr><th>Registrado em</th>{PROVISION_LABELS.map((label) => <th key={label}>{label}</th>)}</tr></thead><tbody>{portfolioReport.history.map((policy) => <tr key={policy.version}><th scope="row">{formatDateTime(policy.changed_at)}</th>{policy.rates_bps.map((rate, index) => <td key={index}>{provisionPercent(rate)}</td>)}</tr>)}</tbody></AdminTable></details></>}</AdminPanel>
    <Suspense fallback={<AdminAlert>Consultando capturas mensais…</AdminAlert>}><div id="roll-rate"><RollRatePanel client={client} filters={filters} /></div></Suspense>
    <p className="a2-report-note">Recebimentos entram pela data do pagamento. Antecipações entram pela data em que foram geradas. Carteira em aberto e estimativa usam o saldo registrado nas parcelas e acordos ativos.</p>
    <AdminPanel title="Ferramentas financeiras"><ul className="a2-tool-list"><li><Link href="/operador/fechamento"><strong>Fechamento mensal</strong><span>Confira o demonstrativo mensal e os Pix efetivamente enviados.</span></Link></li>{operatorCan(membership.operator_role, "finance") && <li><Link href={`/operador/relatorios/recebimentos?${new URLSearchParams({ de: from, ate: to, ...(filters.store ? { loja: filters.store } : {}), ...(filters.segment ? { segmento: filters.segment } : {}) })}`}><strong>Composição dos recebimentos</strong><span>Veja principal, acréscimo, mora, estornos e custo registrado de bureau.</span></Link></li>}<li><Link href="/operador/tesouraria"><strong>Tesouraria</strong><span>Consulte entradas, saídas, compromissos e projeções do crediário.</span></Link></li><li><Link href="/operador/vencidas"><strong>Parcelas vencidas</strong><span>Localize a parcela e confira encargos e registro de pagamento.</span></Link></li></ul></AdminPanel>
  </div></AdminScreen>;
  */
}
