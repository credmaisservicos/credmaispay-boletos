import { ErrorNote } from "@/components/ui";
import { projectedHeadroom, type TreasuryBalance, type TreasuryHorizons } from "@/lib/operator/treasury-horizons";
import { formatCents, formatDay } from "@/lib/ui/labels";

const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const historyLabel = { installment: "Parcelas de venda", agreement: "Parcelas de acordo" };

export function TreasuryHorizonPanel({ projection, balance, preview }: {
  projection: TreasuryHorizons | null; balance: TreasuryBalance; preview: boolean;
}) {
  const hasBalance = balance.status === "available" && balance.environment === "production";
  return <section className="ob-card" aria-labelledby="treasury-horizon-title">
    <div className="ob-head"><div><h2 id="treasury-horizon-title">Projeção de caixa em 7 e 30 dias</h2>
      <p>Os vencimentos são ajustados pelo valor recebido em dia no histórico de cada tipo de parcela.</p></div></div>
    {preview ? <p className="ob-ghost">A projeção usa registros da operação em produção.</p>
      : !projection ? <ErrorNote retry>A projeção de caixa está indisponível.</ErrorNote> : <>
        <div className="overflow-x-auto"><table className="data-table min-w-[740px]">
          <thead><tr><th scope="col">Horizonte</th><th scope="col">Vencimentos</th><th scope="col">Entradas ajustadas</th>
            <th scope="col">Envios com referência</th><th scope="col">Reservas sem data</th><th scope="col">Folga bruta projetada</th></tr></thead>
          <tbody>{projection.horizons.map(row => {
            const headroom = projectedHeadroom(balance, row);
            return <tr key={row.days}>
              <th scope="row">D+{row.days}<br /><small>Até {formatDay(row.through_on)}</small></th>
              <td>{formatCents(row.scheduled_cents)}</td>
              <td>{row.estimated_cents === null ? "Sem histórico comparável" : formatCents(row.estimated_cents)}</td>
              <td>{formatCents(row.payouts_dated_cents)}</td>
              <td><div>Envios {formatCents(row.payouts_undated_cents)}</div><div>Despesas {formatCents(row.expenses_undated_cents)}</div></td>
              <td>{headroom === null ? "Indisponível" : <strong>{formatCents(headroom)}</strong>}</td>
            </tr>;
          })}</tbody>
        </table></div>
        <p className="ob-quiet">Histórico de {formatDay(projection.history_from)} a {formatDay(projection.history_to)}. {projection.history.map(row =>
          `${historyLabel[row.kind]} · ${row.observed_cents > 0 ? `${percent.format(row.on_time_cents / row.observed_cents)} em dia (${row.observed_count} no histórico)` : "sem base comparável"}`
        ).join(". ")}.</p>
        <p className="ob-quiet">A folga soma o saldo Asaas de produção às entradas ajustadas e desconta os envios e as despesas previstas. Despesas sem data ficam reservadas até o mês do horizonte. A estimativa antecede tarifas futuras e a confirmação do crédito no Asaas.</p>
        {!hasBalance && <p className="ob-quiet">Saldo Asaas de produção indisponível para calcular a folga.</p>}
      </>}
  </section>;
}
