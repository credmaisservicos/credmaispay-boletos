import { AdminAlert, AdminPanel, AdminTable } from "@/components/operator/admin-ui";
import { projectedResult, type TreasuryHorizons } from "@/lib/operator/treasury-horizons";
import { formatCents, formatDay } from "@/lib/ui/labels";

const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const historyLabel = { installment: "Parcelas de venda", agreement: "Parcelas de acordo" };

export function TreasuryHorizonPanel({ projection, preview }: { projection: TreasuryHorizons | null; preview: boolean }) {
  return <AdminPanel title="Projeção de caixa" description="Previsão para 7 e 30 dias, ajustada pelo histórico de recebimento de cada tipo de parcela." className="otreas-panel">
    {preview ? <AdminAlert tone="info">A projeção usa registros da operação em produção.</AdminAlert>
      : !projection ? <AdminAlert tone="warning">A projeção de caixa está indisponível.</AdminAlert> : <>
        <AdminTable label="Projeção de caixa em 7 e 30 dias">
          <thead><tr><th scope="col">Horizonte</th><th scope="col">Vencimentos</th><th scope="col">Entradas ajustadas</th>
            <th scope="col">Envios com referência</th><th scope="col">Reservas sem data</th><th scope="col">Resultado projetado</th></tr></thead>
          <tbody>{projection.horizons.map((row) => {
            const result = projectedResult(row);
            return <tr key={row.days}>
              <th scope="row">D+{row.days}<br /><small>Até {formatDay(row.through_on)}</small></th>
              <td>{formatCents(row.scheduled_cents)}</td>
              <td>{row.estimated_cents === null ? "Sem histórico comparável" : formatCents(row.estimated_cents)}</td>
              <td>{formatCents(row.payouts_dated_cents)}</td>
              <td><div>Envios {formatCents(row.payouts_undated_cents)}</div><div>Despesas {formatCents(row.expenses_undated_cents)}</div></td>
              <td>{result === null ? "Indisponível" : <strong>{formatCents(result)}</strong>}</td>
            </tr>;
          })}</tbody>
        </AdminTable>
        <p className="oth-note">Histórico de {formatDay(projection.history_from)} a {formatDay(projection.history_to)}. {projection.history.map((row) =>
          `${historyLabel[row.kind]} · ${row.observed_cents > 0 ? `${percent.format(row.on_time_cents / row.observed_cents)} em dia (${row.observed_count} no histórico)` : "sem base comparável"}`
        ).join(". ")}.</p>
        <p className="oth-note">O resultado é a entrada ajustada menos os envios e as despesas previstas do crediário. O saldo da conta Asaas não entra na conta. Despesas sem data ficam reservadas até o mês do horizonte. A estimativa antecede tarifas futuras e a confirmação do crédito no Asaas.</p>
      </>}
  </AdminPanel>;
}
