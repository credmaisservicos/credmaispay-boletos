import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/actions/auth";
import { RetryButton } from "@/components/retry-button";
import { UnitSelectButton } from "@/components/store/unit-select-button";
import { requireRole } from "@/lib/auth/access";
import { SUMMARY_DEFINITIONS, quickPeriods, readSummaryFilters, summaryHref, summaryTotals } from "@/lib/store/units-summary.mjs";
import { unitPlace } from "@/lib/store/units.mjs";
import { formatCents, formatDay } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Resumo das unidades · CredMaisPay" };

type Unit = { store_id: string; name: string; city: string | null; state: string | null; role: string };
type Row = { store_id: string; name: string; city: string | null; state: string | null; is_first: boolean; sales_count: number; sales_cents: number; sales_cancelled_count: number; applications_waiting: number; advances_open_count: number; advances_open_cents: number; advances_completed_count: number; advances_completed_cents: number; advances_review_count: number };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Read-only summary of every unit this account administers. Nothing here moves money or changes the unit of any tab. */
export default async function UnitsSummaryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  const filters = readSummaryFilters(await searchParams);
  const { data: units, error: unitsError } = await client.rpc("my_units");
  const administered = ((units ?? []) as Unit[]).filter((item) => item.role === "store_admin");
  const denied = !unitsError && administered.length === 0;
  // A unit named in the address that this account does not administer is ignored (the database refuses it anyway).
  const unitFilter = filters.unit && administered.some((item) => item.store_id === filters.unit) ? filters.unit : null;
  const unitIgnored = Boolean(filters.unit) && !unitFilter && !unitsError;
  const { data, error } = denied ? { data: null, error: null } : await client.rpc("owner_units_summary", { p_from: filters.from, p_to: filters.to, ...(unitFilter ? { p_store: unitFilter } : {}) });
  const rows = (data ?? []) as Row[];
  const totals = summaryTotals(rows);
  const periods = quickPeriods(filters.today);
  const chosen = { ...filters, unit: unitFilter };
  const scope = unitFilter ? administered.find((item) => item.store_id === unitFilter)?.name ?? "Unidade" : "Todas as unidades que você administra";
  const noActivity = !error && rows.length > 0 && Object.values(totals).every((value) => value === 0);

  return <>
    <header className="units-top"><strong>CredMaisPay</strong><form action={signOut}><button className="button-secondary" type="submit">Sair</button></form></header>
    <main className="units-main" id="conteudo">
      <div><p><Link className="table-link" href="/unidades">← Minhas unidades</Link></p><h1>Resumo das unidades</h1>
        <p className="units-lead">Visão só de leitura das unidades em que você é responsável. Nada aqui movimenta dinheiro nem muda a unidade que você está usando.</p></div>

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
            <button className="button-secondary" type="submit">Aplicar</button>
          </form>
          {filters.invalid && <p className="info-banner" role="status">{filters.invalid}</p>}
          {unitIgnored && <p className="info-banner" role="status">Essa unidade não está entre as que você administra. Mostrando todas.</p>}
          <p className="unit-scope" role="status"><strong>{scope}</strong> · {formatDay(filters.from)} a {formatDay(filters.to)} (horário de Brasília)</p>
        </section>

        {error && <p className="panel-error" role="alert">Não foi possível carregar o resumo. Os números não foram zerados: eles só não puderam ser consultados. Seus filtros foram mantidos. <RetryButton /></p>}

        {!error && rows.length > 0 && <>
          {rows.length > 1 && <section aria-labelledby="total-title"><h2 id="total-title">Total das {rows.length} unidades</h2>
            <dl className="unit-metrics">
              <div><dt>Vendas concluídas</dt><dd>{plural(totals.sales_count, "venda", "vendas")}</dd><dd className="unit-metric-sub">{formatCents(totals.sales_cents)}</dd></div>
              <div><dt>Propostas aguardando análise</dt><dd>{totals.applications_waiting}</dd></div>
              <div><dt>Antecipações a receber</dt><dd>{formatCents(totals.advances_open_cents)}</dd><dd className="unit-metric-sub">{plural(totals.advances_open_count, "antecipação", "antecipações")}</dd></div>
              <div><dt>Antecipações concluídas</dt><dd>{formatCents(totals.advances_completed_cents)}</dd><dd className="unit-metric-sub">{plural(totals.advances_completed_count, "antecipação", "antecipações")}</dd></div>
            </dl></section>}
          {noActivity && <p className="info-banner" role="status">Nenhuma venda ou antecipação neste período. Mude as datas ou entre em uma unidade para começar a registrar solicitações.</p>}
          <section aria-labelledby="by-unit-title"><h2 id="by-unit-title">Por unidade</h2>
            <ul className="units-grid">{rows.map((row) => <li key={row.store_id} className="unit-card">
              <div><h3>{row.name}</h3><p>{unitPlace(row)}{row.is_first ? " · Primeira unidade" : ""}</p>
                <dl className="unit-metrics is-compact">
                  <div><dt>Vendas concluídas</dt><dd>{plural(row.sales_count, "venda", "vendas")} · {formatCents(row.sales_cents)}</dd>{row.sales_cancelled_count > 0 && <dd className="unit-metric-sub">{plural(row.sales_cancelled_count, "cancelada", "canceladas")} no período</dd>}</div>
                  <div><dt>Propostas aguardando análise</dt><dd>{row.applications_waiting}</dd></div>
                  <div><dt>Antecipações a receber</dt><dd>{formatCents(row.advances_open_cents)} · {plural(row.advances_open_count, "antecipação", "antecipações")}</dd></div>
                  <div><dt>Antecipações concluídas</dt><dd>{formatCents(row.advances_completed_cents)} · {plural(row.advances_completed_count, "antecipação", "antecipações")}</dd></div>
                  {row.advances_review_count > 0 && <div><dt>Envio em revisão</dt><dd>{plural(row.advances_review_count, "antecipação", "antecipações")}</dd></div>}
                </dl></div>
              <UnitSelectButton unitId={row.store_id} className="button-primary">Entrar nesta unidade</UnitSelectButton>
            </li>)}</ul></section>
          <section className="units-panel" aria-labelledby="how-title"><h2 id="how-title">O que cada número conta</h2>
            <ul className="unit-definitions"><li><strong>Vendas concluídas.</strong> {SUMMARY_DEFINITIONS.sales}</li><li><strong>Propostas aguardando análise.</strong> {SUMMARY_DEFINITIONS.waiting}</li><li><strong>Antecipações a receber.</strong> {SUMMARY_DEFINITIONS.open}</li><li><strong>Antecipações concluídas.</strong> {SUMMARY_DEFINITIONS.completed}</li></ul></section>
        </>}
      </>}
    </main>
  </>;
}
