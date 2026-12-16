import type { SupabaseClient } from "@supabase/supabase-js";
import { ErrorNote } from "@/components/ui";
import { PROVISION_LABELS, type readPortfolioFilter } from "@/lib/operator/portfolio-report";
import { loadRollRate, rollRateRows } from "@/lib/operator/portfolio-roll-rate";
import { formatCents, formatMonth } from "@/lib/ui/labels";
import { AdminPanel } from "@/components/operator/admin-ui";
import "./operator-roll-rate.css";

const buckets = ["A vencer", ...PROVISION_LABELS, "Fora da carteira observada"];
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

export async function PortfolioRollRate({ client, filters }: { client: SupabaseClient; filters: ReturnType<typeof readPortfolioFilter> }) {
  const roll = await loadRollRate(client, filters);
  return <AdminPanel title="Mudança de faixa de atraso por mês" description="O roll rate acompanha as mesmas parcelas em duas capturas mensais consecutivas. O filtro por segmento usa o registro do primeiro mês." className="orr-panel">
    {!filters.valid ? <ErrorNote>Confira os filtros da carteira.</ErrorNote> : !roll ? <ErrorNote retry>Não foi possível consultar as capturas mensais.</ErrorNote>
      : roll.months.map(period => <details className="orr-month" key={period.next_month}>
        <summary>{formatMonth(period.previous_month)} a {formatMonth(period.next_month)} · {period.unit_count ? `${period.unit_count} unidade(s)` : "Sem duas capturas"}</summary>
        <div className="orr-content">
          {period.unit_count === 0 ? <p className="orr-note">Este recorte ainda não tem capturas nos dois meses.</p> : period.transitions.length === 0 ? <p className="orr-note">As unidades observadas não tinham parcelas em aberto na captura de origem.</p>
            : <><div className="orr-table-frame overflow-x-auto"><table className="a2-table">
              <thead><tr><th>Origem</th><th>Destino</th><th>Parcelas</th><th>% da faixa de origem</th><th>Saldo na origem</th></tr></thead>
              <tbody>{rollRateRows(period.transitions).map(row => <tr key={`${row.source_bucket}-${row.destination_bucket}`}>
                <td>{buckets[row.source_bucket]}</td><td>{buckets[row.destination_bucket]}</td><td>{row.item_count}</td>
                <td>{percent.format(row.share)}</td><td>{formatCents(row.opening_cents)}</td>
              </tr>)}</tbody>
            </table></div><p className="orr-note">Fora da carteira observada indica ausência na segunda captura, que pode decorrer de pagamento, perda, cancelamento ou acordo.</p></>}
        </div>
      </details>)}
  </AdminPanel>;
}
