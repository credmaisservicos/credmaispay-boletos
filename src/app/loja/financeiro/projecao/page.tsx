import Link from "next/link";
import { FinanceHeading, FinanceSummary } from "@/components/finance-workspace";
import { ErrorNote } from "@/components/ui";
import { forecastBuckets, loadCashForecast, readForecastPeriod } from "@/lib/store/cash-forecast";
import { requireStoreAny } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";
import "@/components/store/store-extras.css";

const path = "/loja/financeiro/projecao";

export default async function StoreCashForecastPage({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string; visao?: string }> }) {
  const { client, membership, storeName } = await requireStoreAny(["repasses_ler", "mensalidade_ler", "consultas_recarregar"]);
  const params = await searchParams;
  const today = todayInBrazil();
  const period = readForecastPeriod(params, today);
  const weekly = params.visao === "semana";
  const viewHref = (week: boolean) => `${path}?${new URLSearchParams({ de: period.from, ate: period.to, ...(week ? { visao: "semana" } : {}) })}`;
  const data = await loadCashForecast(client, period).catch(() => null);
  const rows = data ? forecastBuckets(data.days, period, weekly) : [];
  const subtotal = (value: number | null) => value === null ? "—" : formatCents(value);
  const canGoToFinance = (["repasses_ler", "caixa_ler", "financeiro_ler"] as const).some(cap => storeCan(membership, cap));
  return <div className="page-content store-list-page ob-page">
    <FinanceHeading title="Projeção de caixa" description={storeName} backHref={canGoToFinance ? "/loja/financeiro" : undefined}>
      {data?.can_advances && <Link className="button-secondary" href="/loja/repasses">Ver antecipações</Link>}
      {data?.can_fees && <Link className="button-secondary" href="/loja/mensalidade">Ver mensalidade</Link>}
      {data?.can_topups && <Link className="button-secondary" href="/loja/consultas/recarga#pix-ativos">Ver recargas</Link>}
    </FinanceHeading>
    <section className="ob-card" aria-labelledby="cash-forecast-title">
      <div className="ob-head"><h2 id="cash-forecast-title">Entradas e pagamentos previstos</h2></div>
      <form className="store-filter-grid" method="get" action={path}>
        {weekly && <input type="hidden" name="visao" value="semana" />}
        <label className="store-filter-field">Data inicial<input type="date" name="de" defaultValue={period.from} min={today} max={period.limit} required /></label>
        <label className="store-filter-field">Data final<input type="date" name="ate" defaultValue={period.to} min={today} max={period.limit} required /></label>
        <div className="inline-actions"><button className="button-secondary" type="submit">Consultar período</button></div>
      </form>
      {period.valid && <nav className="ob-chips" aria-label="Agrupamento da projeção">
        <Link className="ob-chip" href={viewHref(false)} aria-current={!weekly ? "true" : undefined}>Por dia</Link>
        <Link className="ob-chip" href={viewHref(true)} aria-current={weekly ? "true" : undefined}>Por semana</Link>
      </nav>}
      {!period.valid ? <ErrorNote>Escolha um período entre hoje e os próximos 90 dias.</ErrorNote>
        : !data ? <ErrorNote retry>Não foi possível carregar a projeção.</ErrorNote> : <>
          {data.can_advances && <p className="ob-quiet">A data da antecipação usa a referência de 24 horas após a aprovação. Confira o crédito no extrato.</p>}
          {data.can_fees && <p className="ob-quiet">A mensalidade estimada usa a tarifa da competência. Confira o valor definitivo em Mensalidade.</p>}
          {data.can_topups && <p className="ob-quiet">Recargas de consultas são opcionais. A tabela mostra os Pix disponíveis na data de expiração.</p>}
          {rows.length === 0 ? <p className="ob-ghost">Nenhum lançamento previsto para o período.</p> : <div className="overflow-x-auto"><table className="data-table store-cards">
            <thead><tr><th>{weekly ? "Semana" : "Data"}</th>
              {data.can_advances && <th>Antecipações previstas</th>}
              {data.can_fees && <><th>Cobranças abertas</th><th>Mensalidades estimadas</th></>}
              {data.can_topups && <th>Recargas Pix opcionais</th>}
              {data.can_advances && data.can_fees && <th>Diferença prevista</th>}
            </tr></thead>
            <tbody>{rows.map(row => <tr key={row.from}>
              <td data-label={weekly ? "Semana" : "Data"}>{formatDay(row.from)}{row.from !== row.to && ` a ${formatDay(row.to)}`}</td>
              {data.can_advances && <td data-label="Antecipações previstas">{formatCents(row.advances_cents)}</td>}
              {data.can_fees && <><td data-label="Cobranças abertas">{formatCents(row.fees_cents)}</td><td data-label="Mensalidades estimadas">
                {row.unknown_fees > 0 ? <>{row.estimated_cents > 0 && <>{formatCents(row.estimated_cents)} · </>}Tarifa em atualização</> : formatCents(row.estimated_cents)}</td></>}
              {data.can_topups && <td data-label="Recargas Pix opcionais">{formatCents(row.topups_cents)}</td>}
              {data.can_advances && data.can_fees && <td data-label="Diferença prevista">{subtotal(row.unknown_fees > 0 ? null : row.advances_cents - row.fees_cents - row.estimated_cents)}</td>}
            </tr>)}</tbody>
          </table></div>}
        </>}
    </section>
    {data && (data.can_advances || data.can_fees) && <section className="store-report-section" aria-labelledby="separate-items-title">
      <h2 id="separate-items-title">Itens sem nova data prevista</h2>
      <FinanceSummary label="Valores fora da projeção do período" metrics={[
        ...(data.can_advances ? [{ label: "Antecipações sem previsão futura", value: subtotal(data.undated_advances_cents), detail: "Em aprovação, vencidas ou em revisão", href: "/loja/repasses#extrato" }] : []),
        ...(data.can_fees ? [{ label: "Cobranças da plataforma já vencidas", value: subtotal(data.overdue_fees_cents), href: "/loja/mensalidade" }] : []),
      ]} />
    </section>}
  </div>;
}
