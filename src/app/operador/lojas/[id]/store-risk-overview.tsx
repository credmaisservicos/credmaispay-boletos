import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import type { OperatorStoreRisk, StoreCreditCeiling } from "@/lib/operator/store-risk";
import { vintageDefaultRate } from "@/lib/operator/vintage";
import { formatCents, formatDay, formatMonth } from "@/lib/ui/labels";

export function StoreRiskOverview({ storeId, risk, ceiling, settingsHref }: {
  storeId: string;
  risk: OperatorStoreRisk;
  ceiling: StoreCreditCeiling | null;
  settingsHref?: string;
}) {
  const { delinquency, vintage } = risk;
  const cohorts = vintage?.slice(0, 3) ?? [];
  return <section className="ob-card grid min-w-0 gap-4" aria-labelledby="store-risk-title">
    <h2 id="store-risk-title">Risco da unidade</h2>
    <div className="grid gap-4 md:grid-cols-2">
      <section aria-labelledby="store-delinquency-title">
        <h3 id="store-delinquency-title">Inadimplência atual</h3>
        {!delinquency ? <ErrorNote retry>Não foi possível consultar a carteira ativa.</ErrorNote> : delinquency.openCents === 0
          ? <p className="ob-quiet">Sem saldo em aberto na carteira ativa em {formatDay(delinquency.asOf)}.</p>
          : <>
            <dl className="grid grid-cols-2 gap-2">
              <div><dt>Saldo em aberto</dt><dd className="font-semibold tabular-nums">{formatCents(delinquency.openCents)}</dd></div>
              <div><dt>Saldo vencido</dt><dd className="font-semibold tabular-nums">{formatCents(delinquency.overdueCents)}</dd></div>
            </dl>
            <p className="ob-quiet">{vintageDefaultRate(delinquency.overdueCents, delinquency.openCents)} da carteira ativa vencida em {formatDay(delinquency.asOf)} · {delinquency.overdueCount.toLocaleString("pt-BR")} parcela(s).</p>
          </>}
      </section>
      {ceiling && <section aria-labelledby="store-exposure-title">
        <div className="ob-head flex-wrap gap-2"><h3 id="store-exposure-title">Teto de exposição</h3>
          {settingsHref && <Link className="table-link action-control" href={settingsHref}>Configurar teto</Link>}
        </div>
        {ceiling.kind === "unavailable" ? <ErrorNote retry>Não foi possível consultar o teto vigente.</ErrorNote> : ceiling.kind === "configured" ? <>
          <dl className="grid grid-cols-2 gap-2">
            <div><dt>Teto vigente</dt><dd className="font-semibold tabular-nums">{formatCents(ceiling.limit_cents)}</dd></div>
            <div><dt>Principal comprometido</dt><dd className="font-semibold tabular-nums">{formatCents(ceiling.open_cents)}</dd></div>
          </dl>
          <p className="ob-quiet">O principal inclui aprovações válidas que ainda aguardam a venda.</p>
        </> : <p className="ob-quiet">Sem teto configurado para esta unidade.</p>}
      </section>}
    </div>
    <section aria-labelledby="store-vintage-title" className="min-w-0 border-t border-line pt-3">
      <div className="ob-head flex-wrap gap-2"><h3 id="store-vintage-title">Safras recentes</h3>
        <Link className="table-link action-control" href={`/operador/safra?loja=${encodeURIComponent(storeId)}`}>Ver relatório da unidade</Link>
      </div>
      {vintage === null ? <ErrorNote retry>Não foi possível consultar as safras da unidade.</ErrorNote> : cohorts.length === 0
        ? <p className="ob-quiet">Nenhuma venda parcelada nos últimos 18 meses.</p>
        : <>
          <p className="ob-quiet">Até três meses com vendas. O percentual mostra a parte do valor parcelado que chegou a cada faixa de atraso.</p>
          <div className="overflow-x-auto"><table className="data-table min-w-[440px]">
            <thead><tr><th scope="col">Mês da venda</th><th scope="col">Parcelado</th><th scope="col">30+ dias</th><th scope="col">60+ dias</th><th scope="col">90+ dias</th></tr></thead>
            <tbody>{cohorts.map(row => <tr key={row.month}>
              <th scope="row">{formatMonth(row.month)}</th><td>{formatCents(row.financed_cents)}</td>
              <td>{vintageDefaultRate(row.late30_cents, row.financed_cents) ?? "—"}</td>
              <td>{vintageDefaultRate(row.late60_cents, row.financed_cents) ?? "—"}</td>
              <td>{vintageDefaultRate(row.late90_cents, row.financed_cents) ?? "—"}</td>
            </tr>)}</tbody>
          </table></div>
        </>}
    </section>
  </section>;
}
