import Link from "next/link";
import { RankBars } from "@/components/charts";
import { FinanceHeading, FinanceSummary } from "@/components/finance-workspace";
import { RetryButton } from "@/components/retry-button";
import { UnitSelectButton, type UnitDestination } from "@/components/store/unit-select-button";
import { requireRole } from "@/lib/auth/access";
import { isPreviewMode } from "@/lib/preview/client";
import { networkApprovalRate, networkComparisonSchema } from "@/lib/store/network-export";
import {
  NETWORK_CATEGORIES, networkCents, networkHref, networkSalesRanking, quickPeriods, readNetworkFilters,
  readSummaryFilters, saoPauloDay, summaryHref,
} from "@/lib/store/units-summary.mjs";
import { formatDateTime, formatDay } from "@/lib/ui/labels";

export type NetworkUnit = {
  store_id: string; name: string; city: string | null; state: string | null;
  neighborhood?: string | null; is_head_office: boolean; active: boolean;
};
type Section = keyof typeof NETWORK_CATEGORIES;
type Filters = ReturnType<typeof readSummaryFilters>;
type ListFilters = ReturnType<typeof readNetworkFilters>;
type Parameters = Record<string, string | string[] | undefined>;
type Total = { store_id: string; category: string; status: string; count: number; cents: string };
type Item = {
  store_id: string; id: string; status: string; occurred_at: string;
  reference: string | null; amount_cents: string | null; detail_id: string | null; source: string | null;
};
type Result = { items: Item[]; totals: Total[]; total_count: number; page: number };
type Category = { label: string; date: string; statuses: Record<string, string> };
type Scope = "unidades" | "pendencias" | "resumo" | "estoque" | "recados" | "padroes" | "metas" | "equipe" | "catalogo" | "dados" | Section;

export function NetworkNavigation({ current, filters }: { current?: Scope; filters?: Filters }) {
  const period = filters ? { ...filters, category: undefined, status: undefined, page: undefined } : undefined;
  return <nav className="inline-actions unit-nav" aria-label="Rede de unidades">
    <Link className="unit-period" aria-current={current === "unidades" ? "true" : undefined} href="/unidades">Visão geral</Link>
    <Link className="unit-period" aria-current={current === "pendencias" ? "true" : undefined} href="/unidades/pendencias">Pendências</Link>
    <Link className="unit-period" aria-current={current === "resumo" ? "true" : undefined} href={filters ? summaryHref(filters) : "/unidades/resumo"}>Resumo da rede</Link>
    <Link className="unit-period" aria-current={current === "solicitacoes" ? "true" : undefined} href={period ? networkHref("solicitacoes", period) : "/unidades/solicitacoes"}>Solicitações e vendas</Link>
    <Link className="unit-period" aria-current={current === "financeiro" ? "true" : undefined} href={period ? networkHref("financeiro", period) : "/unidades/financeiro"}>Financeiro</Link>
    <Link className="unit-period" aria-current={current === "equipe" ? "true" : undefined} href="/unidades/equipe">Filiais e funcionários</Link>
    <Link className="unit-period" aria-current={current === "dados" ? "true" : undefined} href="/unidades/dados">Dados das filiais</Link>
    <Link className="unit-period" aria-current={current === "catalogo" ? "true" : undefined} href="/unidades/catalogo">Catálogo</Link>
    <Link className="unit-period" aria-current={current === "estoque" ? "true" : undefined} href="/unidades/estoque">Estoque da rede</Link>
    <Link className="unit-period" aria-current={current === "recados" ? "true" : undefined} href="/unidades/recados">Recados</Link>
    <Link className="unit-period" aria-current={current === "metas" ? "true" : undefined} href="/unidades/metas">Metas</Link>
    <Link className="unit-period" aria-current={current === "padroes" ? "true" : undefined} href="/unidades/padroes">Padrões</Link>
  </nav>;
}

export function networkUnitLabel(unit: NetworkUnit) {
  return [unit.is_head_office ? "Matriz" : unit.name, unit.neighborhood].filter(Boolean).join(" · ");
}

function PeriodFilters({ filters, units, href, clear, category }: {
  filters: Filters & Partial<ListFilters>; units: NetworkUnit[]; href: (filters: Filters) => string; clear: boolean; category?: Category;
}) {
  return <section className="units-panel" aria-labelledby="network-period-title">
    <h2 id="network-period-title">Período e unidade</h2>
    <nav className="unit-periods" aria-label="Períodos rápidos">
      {quickPeriods(filters.today).map((period) => <Link className="unit-period" key={period.key}
        href={href({ ...filters, from: period.from, to: period.to })}
        aria-current={filters.from === period.from && filters.to === period.to ? "true" : undefined}>{period.label}</Link>)}
    </nav>
    <form className="unit-filter-form" method="get">
      {filters.category && <input type="hidden" name="categoria" value={filters.category} />}
      <label className="store-filter-field">Unidade
        <select id="sum-unit" name="unidade" defaultValue={filters.unit ?? ""}>
          <option value="">Todas as unidades</option>
          {units.filter((unit) => unit.active).map((unit) => <option key={unit.store_id} value={unit.store_id}>{networkUnitLabel(unit)}</option>)}
        </select>
      </label>
      <label className="store-filter-field">De<input name="de" type="date" defaultValue={filters.from} required /></label>
      <label className="store-filter-field">Até<input name="ate" type="date" defaultValue={filters.to} required /></label>
      {category && <label className="store-filter-field">{filters.category === "balcao" ? "Pagamento" : "Situação"}
        <select name="situacao" defaultValue={filters.status ?? ""}>
          <option value="">Todas</option>
          {Object.entries(category.statuses).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
        </select>
      </label>}
      <button className="button-secondary" type="submit">Aplicar filtros</button>
    </form>
    {filters.invalid && <p className="info-banner" role="status">{filters.invalid}</p>}
    {clear && <p className="info-banner" role="status">Unidade indisponível neste resumo. <Link href={href({ ...filters, unit: null })}>Ver todas neste período</Link></p>}
    {filters.invalidStatus && <p className="info-banner" role="status">Situação indisponível nesta categoria. Mostrando todas as situações.</p>}
    <p className="unit-scope">{formatDay(filters.from)} a {formatDay(filters.to)} (horário de Brasília)</p>
    {category && <p className="unit-scope">{category.date}.</p>}
  </section>;
}

const brNumber = new Intl.NumberFormat("pt-BR");
const countLabel = (count: number, one: string, many: string) => `${brNumber.format(count)} ${count === 1 ? one : many}`;

function addTotals(rows: Total[]) {
  return rows.reduce((total, row) => ({ count: total.count + row.count, cents: total.cents + BigInt(row.cents) }), { count: 0, cents: BigInt(0) });
}

function overviewMetrics(totals: Total[], filters: Filters) {
  const forCategory = (category: string, statuses?: string[]) =>
    addTotals(totals.filter((row) => row.category === category && (!statuses || statuses.includes(row.status))));
  const credit = forCategory("vendas", ["active", "paid"]);
  const retail = forCategory("balcao");
  const review = forCategory("propostas", ["submitted", "in_review"]);
  const signature = forCategory("propostas", ["awaiting_signature"]);
  return [
    { label: "Vendas no crediário", value: networkCents(credit.cents), detail: countLabel(credit.count, "venda concluída", "vendas concluídas"),
      href: networkHref("solicitacoes", filters, { category: "vendas", status: "completed" }) },
    { label: "Vendas pagas no balcão", value: networkCents(retail.cents), detail: countLabel(retail.count, "venda", "vendas"),
      href: networkHref("solicitacoes", filters, { category: "balcao" }) },
    { label: "Propostas em análise ou na fila", value: brNumber.format(review.count),
      href: networkHref("solicitacoes", filters, { category: "propostas", status: "analysis" }) },
    { label: "Aprovadas aguardando aceite", value: brNumber.format(signature.count),
      href: networkHref("solicitacoes", filters, { category: "propostas", status: "awaiting_signature" }) },
    ...Object.entries(NETWORK_CATEGORIES.financeiro.antecipacoes.statuses).map(([status, label]) => {
      const advance = forCategory("antecipacoes", [status]);
      return { label: `Antecipações · ${label}`, value: networkCents(advance.cents),
        detail: countLabel(advance.count, "antecipação", "antecipações"),
        href: networkHref("financeiro", filters, { category: "antecipacoes", status }) };
    }),
  ];
}

export async function NetworkSummary({ client, units, filters, invalidUnit }: {
  client: Awaited<ReturnType<typeof requireRole>>["client"]; units: NetworkUnit[]; filters: Filters; invalidUnit: boolean;
}) {
  const unavailable = invalidUnit || Boolean(filters.unit && !units.some((unit) => unit.store_id === filters.unit && unit.active));
  const visible = units.filter((unit) => unit.active && (!filters.unit || unit.store_id === filters.unit));
  const args = { p_from: filters.from, p_to: filters.to, p_store: filters.unit };
  const [query, comparison, preview] = unavailable ? [null, null, true] : await Promise.all([
    client.rpc("store_network_overview", args), client.rpc("store_network_comparison", args), isPreviewMode(),
  ]);
  const result = query?.data as Result | null;
  const parsed = networkComparisonSchema.safeParse(comparison?.data);
  const rows = parsed.success && parsed.data.length === visible.length ? new Map(parsed.data.map((unit) => [unit.store_id, unit])) : null;
  const complete = rows && visible.every((unit) => rows.has(unit.store_id));
  const unitLabels = new Map(visible.map((unit) => [unit.store_id, networkUnitLabel(unit)]));
  const ranking = complete && rows && visible.length > 1 ? networkSalesRanking([...rows.values()]) : [];
  const exportLink = (format: "csv" | "ofx") => `/unidades/resumo/exportar?${summaryHref(filters).split("?")[1]}&formato=${format}`;
  return <div className="units-main">
      <FinanceHeading title="Resumo da rede" description="Compare vendas, propostas e antecipações da matriz e das filiais." />
      <NetworkNavigation current="resumo" filters={unavailable ? { ...filters, unit: null } : filters} />
      <PeriodFilters filters={filters} units={units} href={summaryHref} clear={unavailable} />
      {query && !result && <p className="panel-error" role="alert">Não foi possível consultar o resumo da rede. <RetryButton /></p>}
      {result && <section aria-labelledby="network-total-title">
          <h2 id="network-total-title">{filters.unit ? networkUnitLabel(visible[0]) : `Total das ${visible.length} unidades`}</h2>
          <FinanceSummary label="Indicadores no período" metrics={overviewMetrics(result.totals, filters)} />
          <p className="unit-scope">Propostas pela data de criação. Antecipações creditadas pela data do crédito e as demais pela data de geração.</p>
        </section>}
      {comparison && !complete && <p className="panel-error" role="alert">Não foi possível carregar o comparativo por unidade. <RetryButton /></p>}
      {complete && rows && <section className="units-panel min-w-0" aria-labelledby="network-by-unit-title">
        <h2 id="network-by-unit-title">Comparativo por unidade</h2>
        {ranking.length > 0 && <div className="mb-4">
          <RankBars title="Volume de vendas por unidade" empty="Nenhuma venda registrada neste período." rows={ranking.map((bar) => ({
            key: bar.store_id, label: unitLabels.get(bar.store_id) ?? "Unidade", value: bar.value, display: bar.display,
            href: summaryHref(filters, { unit: bar.store_id }),
          }))} />
          <p className="unit-scope">Crediário e balcão somados. O gráfico mostra até dez unidades com os maiores valores.</p>
        </div>}
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-labelledby="network-by-unit-title">
          <table className="data-table">
            <thead><tr>
              <th scope="col">Unidade</th><th scope="col">Vendas no crediário</th><th scope="col">Vendas no balcão</th>
              <th scope="col">Aprovação</th><th scope="col">Antecipações creditadas</th><th scope="col">Atraso informativo</th>
            </tr></thead>
            <tbody>{visible.map((unit) => {
              const metric = rows.get(unit.store_id);
              if (!metric) return null;
              const rate = networkApprovalRate(metric.approved_count, metric.decided_count);
              return <tr key={unit.store_id}>
                <th scope="row"><Link className="row-subtle-link" href={summaryHref(filters, { unit: unit.store_id })}>{networkUnitLabel(unit)}</Link></th>
                <td><strong>{networkCents(metric.sale_cents)}</strong><br />{countLabel(metric.sale_count, "venda", "vendas")}</td>
                <td><strong>{networkCents(metric.retail_cents)}</strong><br />{countLabel(metric.retail_count, "venda", "vendas")}</td>
                <td>{rate ? <><strong>{rate}</strong><br />{brNumber.format(metric.approved_count)} de {brNumber.format(metric.decided_count)} decisões</> : "Sem decisões"}</td>
                <td><strong>{networkCents(metric.advance_cents)}</strong><br />{countLabel(metric.advance_count, "antecipação", "antecipações")}</td>
                <td>{countLabel(metric.late_sales, "venda", "vendas")}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        <p className="unit-scope">A aprovação usa decisões finais tomadas no período. O atraso mostra vendas ativas com parcelas do período que seguem vencidas. A CredMaisPay faz a cobrança.</p>
        {!preview && !filters.invalid && <>
          <div className="inline-actions">
            <a className="button-secondary" href={exportLink("csv")} download>Baixar comparativo CSV</a>
            <a className="button-secondary" href={exportLink("ofx")} download>Baixar créditos OFX</a>
          </div>
          <p className="unit-scope">O OFX inclui antecipações e repasses creditados no período. O saldo do arquivo soma esses créditos.</p>
        </>}
      </section>}
    </div>;
}

const SOURCES: Record<string, string> = {
  entry: "Entrada", installment: "Parcela", agreement: "Acordo", advance: "Antecipação",
  monthly: "Mensalidade", setup: "Taxa de adesão", warranty: "Garantia", exchange: "Troca",
  return: "Devolução", repair: "Reparo", credit: "Crediário", cash: "Dinheiro", pix: "Pix",
  debit_card: "Cartão de débito", credit_card: "Cartão de crédito",
};

function RowLink({ row, category }: { row: Item; category: string }) {
  let destination: UnitDestination = "solicitacao";
  if (category === "fichas") destination = "ficha";
  if (category === "balcao" || (category === "caixa" && row.status === "retail")) destination = "balcao";
  if (category === "pos-venda") destination = row.source === "credit" ? "pos-venda" : "pos-venda-balcao";
  if (category === "mensalidades") destination = "mensalidade";
  if (category === "caixa" && !row.detail_id) destination = "caixa";
  const label = destination === "mensalidade" ? "Ver cobrança" : destination === "caixa" ? "Abrir caixa do dia" : "Abrir registro";
  return <UnitSelectButton unitId={row.store_id} destination={destination} recordId={row.detail_id}
    caseId={destination === "pos-venda-balcao" ? row.id : undefined}
    day={destination === "caixa" ? saoPauloDay(new Date(row.occurred_at)) : undefined}
    className="button-secondary">{label}</UnitSelectButton>;
}

function FinanceTotals({ rows, units, statuses }: { rows: Total[]; units: NetworkUnit[]; statuses: Record<string, string> }) {
  const activeStatuses = Object.entries(statuses).filter(([status]) => rows.some((row) => row.status === status));
  if (activeStatuses.length === 0) return null;
  return <section aria-labelledby="network-finance-total"><h2 id="network-finance-total">Totais no período</h2>
    <FinanceSummary label="Totais da consulta" metrics={activeStatuses.map(([status, label]) => {
      const amount = addTotals(rows.filter((row) => row.status === status));
      return { label, value: networkCents(amount.cents), detail: countLabel(amount.count, "registro", "registros") };
    })} />
    {units.length > 1 && <details className="units-panel mt-3">
      <summary className="disclosure-button">Ver totais por unidade</summary>
      <ul className="units-list">{units.flatMap((unit) => rows.filter((row) => row.store_id === unit.store_id).map((row) =>
        <li key={`${unit.store_id}:${row.status}`}><span>{networkUnitLabel(unit)} · {statuses[row.status]}</span><strong>{networkCents(row.cents)}</strong></li>))}</ul>
    </details>}
  </section>;
}

export async function NetworkList({ section, searchParams }: { section: Section; searchParams: Promise<Parameters> }) {
  const [{ client }, params] = await Promise.all([requireRole(["store_admin", "store_staff"]), searchParams]);
  const { data: network, error: accessError } = await client.rpc("my_store_network");
  const units = (network ?? []) as NetworkUnit[];
  const filters = readNetworkFilters(section, params);
  const title = section === "solicitacoes" ? "Solicitações e vendas da rede" : "Financeiro da rede";
  if (accessError || units.length === 0) return <div className="units-main"><FinanceHeading title={title} />
      {accessError ? <p className="panel-error" role="alert">Não foi possível confirmar o acesso à rede. <RetryButton /></p>
        : <p className="panel-error" role="alert">Acesso restrito à administração da matriz.</p>}
      <Link className="button-secondary" href="/unidades">Minhas unidades</Link>
    </div>;

  const categories: Record<string, Category> = NETWORK_CATEGORIES[section];
  const category = categories[filters.category];
  const unavailable = Boolean(filters.unit && !units.some((unit) => unit.store_id === filters.unit && unit.active));
  const query = unavailable ? null : await client.rpc("store_network_overview", { p_from: filters.from, p_to: filters.to,
    p_store: filters.unit, p_category: filters.category, p_status: filters.status, p_page: filters.page });
  const result = query?.data as Result | null;
  const feePixAccess = section === "financeiro" && filters.category === "mensalidades" && !(await isPreviewMode())
    ? await client.rpc("store_network_fee_pix_access") : null;
  const unitOf = new Map(units.map((unit) => [unit.store_id, unit]));
  const pages = result ? Math.max(1, Math.ceil(result.total_count / 30)) : 1;
  return <div className="units-main">
      <FinanceHeading title={title} />
      <NetworkNavigation current={section} filters={unavailable ? { ...filters, unit: null } : filters} />
      <section className="units-panel" aria-labelledby="network-category-title">
        <h2 id="network-category-title">{category.label}</h2>
        <nav className="unit-periods" aria-label="Categoria">
          {Object.entries(categories).map(([key, value]) => <Link className="unit-period" key={key}
            href={networkHref(section, filters, { category: key, status: null, page: 1 })}
            aria-current={key === filters.category ? "true" : undefined}>{value.label}</Link>)}
        </nav>
      </section>
      {feePixAccess?.data === true && <div className="inline-actions">
        <Link className="button-primary" href="/unidades/financeiro/mensalidades">Pagar mensalidades com um Pix</Link>
      </div>}
      <PeriodFilters filters={filters} units={units} category={category} clear={unavailable}
        href={(period) => networkHref(section, { ...filters, ...period, page: 1 })} />
      {query && !result && <p className="panel-error" role="alert">Não foi possível carregar os registros. <RetryButton /></p>}
      {result && <>
        {section === "financeiro" && <FinanceTotals rows={result.totals} units={units.filter((unit) => unit.active && (!filters.unit || filters.unit === unit.store_id))}
          statuses={category.statuses} />}
        <section className="units-panel" aria-labelledby="network-items-title">
          <h2 id="network-items-title">Registros</h2>
          <p>{result.total_count ? countLabel(result.total_count, "registro", "registros") : "Nenhum registro com estes filtros."}</p>
          <ul className="units-list network-records">{result.items.map((row) => {
            const unit = unitOf.get(row.store_id);
            const status = category.statuses[row.status] ?? "Situação registrada";
            const source = row.source && SOURCES[row.source];
            const unitName = unit ? networkUnitLabel(unit) : "Unidade da rede";
            const title = row.reference ?? source ?? status;
            return <li key={`${row.id}:${row.status}`}><div>
              <strong>{title}</strong>
              <p>{unitName} · {formatDateTime(row.occurred_at)}</p>
              <p>{[row.reference && source, status !== title && status, row.amount_cents === null ? null : networkCents(row.amount_cents)].filter(Boolean).join(" · ")}</p>
            </div><RowLink row={row} category={filters.category} /></li>;
          })}</ul>
          {pages > 1 && <nav className="unit-periods" aria-label="Paginação">
            {result.page > 1 && <Link className="unit-period" href={networkHref(section, filters, { page: result.page - 1 })}>Anterior</Link>}
            <span className="unit-period" aria-current="page">Página {result.page} de {pages}</span>
            {result.page < pages && <Link className="unit-period" href={networkHref(section, filters, { page: result.page + 1 })}>Próxima</Link>}
          </nav>}
        </section>
      </>}
    </div>;
}
