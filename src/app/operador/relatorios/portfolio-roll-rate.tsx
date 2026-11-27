import type { SupabaseClient } from "@supabase/supabase-js";
import { ErrorNote } from "@/components/ui";
import { PROVISION_LABELS, type readPortfolioFilter } from "@/lib/operator/portfolio-report";
import { loadRollRate, rollRateRows } from "@/lib/operator/portfolio-roll-rate";
import { formatCents, formatMonth } from "@/lib/ui/labels";

const buckets = ["A vencer", ...PROVISION_LABELS, "Fora da carteira observada"];
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

export async function PortfolioRollRate({ client, filters }: { client: SupabaseClient; filters: ReturnType<typeof readPortfolioFilter> }) {
  const roll = await loadRollRate(client, filters);
  return <section className="ob-card" aria-labelledby="roll-rate">
    <div className="ob-head"><div><h2 id="roll-rate">Mudança de faixa de atraso por mês</h2>
      <p>O roll rate acompanha as mesmas parcelas em duas capturas mensais consecutivas. O filtro por segmento usa o registro do primeiro mês.</p></div></div>
    {!filters.valid ? <ErrorNote>Confira os filtros da carteira.</ErrorNote> : !roll ? <ErrorNote retry>Não foi possível consultar as capturas mensais.</ErrorNote>
      : roll.months.map(period => <details className="ob-fold" key={period.next_month}>
        <summary className="disclosure-button">{formatMonth(period.previous_month)} a {formatMonth(period.next_month)} · {period.unit_count ? `${period.unit_count} unidade(s)` : "Sem duas capturas"}</summary>
        <div className="ob-fold-content overflow-x-auto">
          {period.unit_count === 0 ? <p className="ob-quiet">Este recorte ainda não tem capturas nos dois meses.</p> : period.transitions.length === 0 ? <p className="ob-quiet">As unidades observadas não tinham parcelas em aberto na captura de origem.</p>
            : <><table className="data-table min-w-[640px]">
              <thead><tr><th>Origem</th><th>Destino</th><th>Parcelas</th><th>% da faixa de origem</th><th>Saldo na origem</th></tr></thead>
              <tbody>{rollRateRows(period.transitions).map(row => <tr key={`${row.source_bucket}-${row.destination_bucket}`}>
                <td>{buckets[row.source_bucket]}</td><td>{buckets[row.destination_bucket]}</td><td>{row.item_count}</td>
                <td>{percent.format(row.share)}</td><td>{formatCents(row.opening_cents)}</td>
              </tr>)}</tbody>
            </table><p className="ob-quiet">Fora da carteira observada indica ausência na segunda captura, que pode decorrer de pagamento, perda, cancelamento ou acordo.</p></>}
        </div>
      </details>)}
  </section>;
}
