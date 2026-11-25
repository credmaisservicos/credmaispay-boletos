import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/actions/auth";
import { RetryButton } from "@/components/retry-button";
import { FinanceHeading, FinanceSummary } from "@/components/finance-workspace";
import { UnitSelectButton } from "@/components/store/unit-select-button";
import { requireRole } from "@/lib/auth/access";
import { SUMMARY_DEFINITIONS, quickPeriods, readSummaryFilters, summaryHref, summaryTotals } from "@/lib/store/units-summary.mjs";
import { unitPlace } from "@/lib/store/units.mjs";
import { formatCents, formatDay } from "@/lib/ui/labels";
import { NetworkSummary, type NetworkUnit } from "../network-overview";

export const metadata: Metadata = { title: "Resumo das unidades · CredMaisPay" };

type Unit = { store_id: string; name: string; city: string | null; state: string | null; role: string; active: boolean };
type Row = { store_id: string; name: string; city: string | null; state: string | null; is_first: boolean; sales_count: number; sales_cents: number; sales_cancelled_count: number; applications_waiting: number; advances_open_count: number; advances_open_cents: number; advances_completed_count: number; advances_completed_cents: number; advances_review_count: number };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Read-only summary of every unit this account administers. Nothing here moves money or changes the unit of any tab. */
export default async function UnitsSummaryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  const [params, { data: units, error: unitsError }, { data: network }] = await Promise.all([
    searchParams, client.rpc("my_units"), client.rpc("my_store_network"),
  ]);
  const filters = readSummaryFilters(params);
  if (network?.length) return <NetworkSummary client={client} units={network as NetworkUnit[]} filters={filters} />;
  const administered = ((units ?? []) as Unit[]).filter((item) => item.role === "store_admin" && item.active);
  const denied = !unitsError && administered.length === 0;
  // A unit named in the address that this account does not administer is ignored (the database refuses it anyway).
  const unitFilter = filters.unit && administered.some((item) => item.store_id === filters.unit) ? filters.unit : null;
  const unitIgnored = Boolean(filters.unit) && !unitFilter && !unitsError;
  const { data, error } = denied || unitsError ? { data: null, error: null } : await client.rpc("owner_units_summary", { p_from: filters.from, p_to: filters.to, ...(unitFilter ? { p_store: unitFilter } : {}) });
  const expected = new Set(administered.filter((item) => !unitFilter || item.store_id === unitFilter).map((item) => item.store_id));
  const rows = ((Array.isArray(data) ? data : []) as Row[]).filter((row) => expected.has(row.store_id));
  const complete = !unitsError && !error && Array.isArray(data) && new Set(rows.map((row) => row.store_id)).size === expected.size && rows.length === expected.size;
  const totals = summaryTotals(rows);
  const singleDay = filters.from === filters.to && filters.to <= filters.today ? filters.to : undefined;
  const periods = quickPeriods(filters.today);
  const chosen = { ...filters, unit: unitFilter };
  const scope = unitFilter ? administered.find((item) => item.store_id === unitFilter)?.name ?? "Unidade" : "Todas as unidades que você administra";
  const noActivity = complete && rows.length > 0 && Object.values(totals).every((value) => value === 0);
  const reviewCount = rows.reduce((sum, row) => sum + row.advances_review_count, 0);

  return <>
    <header className="units-top"><strong>CredMaisPay</strong><form action={signOut}><button className="button-secondary" type="submit">Sair</button></form></header>
    <main className="units-main" id="conteudo">
      <FinanceHeading title="Resumo das unidades" description="Compare vendas, propostas e antecipações das unidades que você administra. A seleção abaixo filtra o resumo desta tela.">
        <Link className="button-secondary" href="/unidades">Minhas unidades</Link>
      </FinanceHeading>

      {denied && <section className="units-panel" role="alert"><h2>Acesso restrito a responsáveis</h2>
        <p>Você não é responsável por nenhuma unidade, por isso não há resumo para mostrar. Quem é funcionário vê os dados da própria unidade no painel dela.</p>
        <p><Link className="button-primary" href="/unidades">Voltar para Minhas unidades</Link></p></section>}

      {unitsError && <p className="panel-error" role="alert">Não foi possível carregar suas unidades. Isso não significa que você não tenha acesso. <RetryButton /></p>}

      {!denied && <>
        <section className="units-panel" aria-labelledby="filters-title"><h2 id="filters-title">Período e unidade</h2>
          <nav className="unit-periods" aria-label="Períodos rápidos">{periods.map((period) => <Link key={period.key} className="unit-period" href={summaryHref(chosen, { from: period.from, to: period.to })} aria-current={filters.from === period.from && filters.to === period.to ? "true" : undefined}>{period.label}</Link>)}</nav>
          <form method="get" className="unit-filter-form">
            <label className="store-filter-field" htmlFor="sum-unit">Unidade<select id="sum-unit" name="unidade" defaultValue={unitFilter ?? ""}><option value="">Todas as unidades</option>{administered.map((item) => <option key={item.store_id} value={item.store_id}>{item.name}</option>)}</select></label>
            <label className="store-filter-field" htmlFor="sum-from">De<input id="sum-from" name="de" type="date" defaultValue={filters.from} max={filters.to} required /></label>
            <label className="store-filter-field" htmlFor="sum-to">Até<input id="sum-to" name="ate" type="date" defaultValue={filters.to} min={filters.from} required /></label>
            <button className="button-secondary" type="submit">Filtrar resumo</button>
          </form>
          {filters.invalid && <p className="info-banner" role="status">{filters.invalid}</p>}
          {unitIgnored && <p className="info-banner" role="status">Essa unidade não está entre as que você administra. Mostrando todas.</p>}
          {unitFilter && <Link className="button-secondary" href={summaryHref(chosen, { unit: null })}>Comparar todas neste período</Link>}
          <p className="unit-scope" role="status"><strong>{scope}</strong> · {formatDay(filters.from)} a {formatDay(filters.to)} (horário de Brasília)</p>
        </section>

        {error && <p className="panel-error" role="alert">Não foi possível carregar o resumo. Os números não foram zerados: eles só não puderam ser consultados. Seus filtros foram mantidos. <RetryButton /></p>}

        {!unitsError && !error && !complete && <p className="panel-error" role="alert">O resumo não confirmou todas as unidades deste recorte. <RetryButton /></p>}
        {!error && rows.length > 0 && <>
          {reviewCount > 0 && <p className="info-banner" role="status">{plural(reviewCount, "antecipação", "antecipações")} em revisão nas unidades deste resumo. Confira a situação por unidade.</p>}
          {complete && rows.length > 1 && <section aria-labelledby="total-title"><h2 id="total-title">Total das {rows.length} unidades</h2>
            <FinanceSummary label="Totais no recorte do resumo" metrics={[
              { label: "Vendas concluídas", value: formatCents(totals.sales_cents), detail: plural(totals.sales_count, "venda", "vendas") },
              { label: "Propostas em análise", value: totals.applications_waiting, detail: "Posição atual de cada unidade." },
              { label: "Antecipações a receber", value: formatCents(totals.advances_open_cents), detail: `${plural(totals.advances_open_count, "antecipação", "antecipações")} · posição atual` },
              { label: "Antecipações concluídas", value: formatCents(totals.advances_completed_cents), detail: `${plural(totals.advances_completed_count, "antecipação", "antecipações")} · pela data do crédito` },
            ]} /></section>}
          {noActivity && <p className="info-banner" role="status">Nenhuma venda ou antecipação neste período. Mude as datas ou entre em uma unidade para começar a registrar solicitações.</p>}
          <section aria-labelledby="by-unit-title"><h2 id="by-unit-title">Por unidade</h2>
            <ul className="units-grid">{rows.map((row) => <li key={row.store_id} className="unit-card">
              <div><h3>{row.name}</h3><p>{unitPlace(row)}{row.is_first ? " · Primeira unidade" : ""}</p>
                <dl className="unit-metrics is-compact">
                  <div><dt>Vendas concluídas</dt><dd>{plural(row.sales_count, "venda", "vendas")} · {formatCents(row.sales_cents)}</dd>{row.sales_cancelled_count > 0 && <dd className="unit-metric-sub">{plural(row.sales_cancelled_count, "cancelada", "canceladas")} no período</dd>}</div>
                  <div><dt>Propostas aguardando análise agora</dt><dd>{row.applications_waiting}</dd></div>
                  <div><dt>Antecipações a receber agora</dt><dd>{formatCents(row.advances_open_cents)} · {plural(row.advances_open_count, "antecipação", "antecipações")}</dd></div>
                  <div><dt>Antecipações creditadas no período</dt><dd>{formatCents(row.advances_completed_cents)} · {plural(row.advances_completed_count, "antecipação", "antecipações")}</dd></div>
                  {row.advances_review_count > 0 && <div><dt>Envio em revisão</dt><dd>{plural(row.advances_review_count, "antecipação", "antecipações")}</dd></div>}
                </dl></div>
              <div className="inline-actions">
                <UnitSelectButton unitId={row.store_id} destination="financeiro" day={singleDay} className="button-primary">Abrir financeiro da unidade</UnitSelectButton>
                <UnitSelectButton unitId={row.store_id} destination="recebimentos" day={singleDay} className="button-secondary">{singleDay ? "Ver créditos deste dia" : "Abrir recebimentos"}</UnitSelectButton>
                {singleDay && <UnitSelectButton unitId={row.store_id} destination="caixa" day={singleDay} className="button-secondary">Abrir caixa deste dia</UnitSelectButton>}
                {row.advances_review_count > 0 && <UnitSelectButton unitId={row.store_id} destination="revisao" className="button-secondary">Ver envios em revisão</UnitSelectButton>}
                {!unitFilter && <Link className="row-subtle-link" href={summaryHref(chosen, { unit: row.store_id })}>Conferir só esta unidade no resumo</Link>}
              </div>
            </li>)}</ul></section>
          <details className="units-panel"><summary className="disclosure-button">O que cada número conta</summary>
            <ul className="unit-definitions"><li><strong>Vendas concluídas.</strong> {SUMMARY_DEFINITIONS.sales}</li><li><strong>Propostas aguardando análise.</strong> {SUMMARY_DEFINITIONS.waiting}</li><li><strong>Antecipações a receber.</strong> {SUMMARY_DEFINITIONS.open}</li><li><strong>Antecipações concluídas.</strong> {SUMMARY_DEFINITIONS.completed}</li></ul></details>
        </>}
      </>}
    </main>
  </>;
}
