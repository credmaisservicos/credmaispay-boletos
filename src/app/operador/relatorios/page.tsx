import Link from "next/link";
import { Download } from "lucide-react";
import {
  AdminAlert,
  AdminBadge,
  AdminEmpty,
  AdminHeading,
  AdminMetric,
  AdminMetrics,
  AdminPanel,
  AdminScreen,
  AdminTable,
} from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { loadPortfolioReport, readPortfolioFilter } from "@/lib/operator/portfolio-report";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { numericRows, reportPeriod, REPORT_PERIODS, type AgingRow, type MonthRow } from "@/lib/queries/reports";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents, formatMonth } from "@/lib/ui/labels";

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
  const [{ data: monthData, error: monthError }, portfolioReport, { data: cohortData, error: cohortError }, { data: stores, error: storesError }] = await Promise.all([
    client.rpc("financial_report", {
      p_from: from,
      p_to: to,
      p_store_id: filters.valid ? filters.store : null,
      p_segment: filters.valid ? filters.segment : null,
    }),
    loadPortfolioReport(client, filters),
    client.rpc("sales_cohort_report", { p_from: from }),
    loadOperatorStoreOptions(client),
  ]);
  const months = numericRows<MonthRow>(monthData);
  const reportUnavailable = Boolean(monthError || cohortError || storesError);
  const portfolioUnavailable = filters.valid && !portfolioReport;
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
    ? await client.rpc("financial_report", {
        p_from: previousFrom,
        p_to: previousTo,
        p_store_id: filters.valid ? filters.store : null,
        p_segment: filters.valid ? filters.segment : null,
      })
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
      <AdminHeading
        title="Financeiro e resultados"
        description="Financeiro, risco da carteira e atendimento — o retrato do negócio sem montar relatório na mão."
        actions={
          <>
            <Link className="btn" href="/operador/financeiro">
              Financeiro
            </Link>
            <a className="btn" href={`/operador/relatorios/exportar?${new URLSearchParams({ periodo: period.key, ...(filters.store ? { loja: filters.store } : {}), ...(filters.segment ? { segmento: filters.segment } : {}) })}`}>
              <Download size={14} aria-hidden="true" /> Exportar CSV
            </a>
          </>
        }
      />
      {(reportUnavailable || portfolioUnavailable) && <AdminAlert tone="danger">NÃ£o foi possÃ­vel carregar todos os dados do relatÃ³rio. Atualize a pÃ¡gina para tentar novamente.</AdminAlert>}
      <AdminPanel title="Período e filtros">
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
      </AdminPanel>
      {!reportUnavailable && <>
      <AdminMetrics>
        <AdminMetric label="Receita no período" value={formatCents(revenue)} hint="Comissões, mensalidades e taxas" />
        <AdminMetric label="Recebido de clientes" value={formatCents(received)} hint="Entradas, parcelas e acordos" />
        <AdminMetric
          label="Carteira em aberto"
          value={portfolioUnavailable ? "IndisponÃ­vel" : formatCents(portfolio)}
          hint={portfolioUnavailable ? "Risco da carteira indisponÃ­vel" : `${pct(overdueTotal, portfolio)} vencida`}
          tone="attn"
        />
        <AdminMetric label="Mensalidades e adesões" value={formatCents(fees)} hint="Pagas pelas lojas no período" />
      </AdminMetrics>
      <AdminPanel title="Receita mês a mês" description={period.label}>
        <ReportLineChart title="Resultado bruto" points={cashSeries} compareOn={compareOn} />
      </AdminPanel>
      <AdminPanel title="Safras de venda" description="Inadimplência da safra por mês">
        <AdminTable label="Safras de venda" scroll>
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
        </AdminTable>
      </AdminPanel>
      </>}
    </AdminScreen>
  );
}
