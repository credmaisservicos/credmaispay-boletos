import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireOperatorPermission } from "@/lib/operator/context";
import { selectAllPages } from "@/lib/queries/batch";
import { shiftMonth } from "@/lib/operator/finance-view";
import { loadTreasuryHorizons } from "@/lib/operator/treasury-horizons";
import { operatorMonthRange } from "@/lib/operator-modules";
import { isPreviewMode } from "@/lib/preview/client";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { TreasuryHorizonPanel } from "./treasury-horizons";
import {
  AdminAlert,
  AdminBadge,
  AdminEmpty,
  AdminHeading,
  AdminMetric,
  AdminMetrics,
  AdminPanel,
  AdminTable,
} from "@/components/operator/admin-ui";
import "./operator-treasury.css";

type Treasury = {
  received_cents: number;
  net_cents: number;
  receipt_fees_cents: number;
  transfer_fees_cents: number;
  fees_cents: number;
  committed_payouts_cents: number;
  pending_operations: number;
  pending_transfers: number;
  charges_cents: number;
  expenses_planned_cents: number;
};
type StoreResult = { store_id: string; name: string; received_cents: number; payouts_cents: number; result_cents: number };

export default async function TreasuryPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { client } = await requireOperatorPermission("finance");
  const [params, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const current = todayInBrazil().slice(0, 7);
  const month = operatorMonthRange(params.mes ?? "") ? params.mes! : current;
  const period = operatorMonthRange(month)!;
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-15T12:00:00Z`),
  );
  const [{ data, error }, { data: forecast, error: forecastError }, { data: byStore, error: byStoreError }, projection, transfers] =
    await Promise.all([
      client.rpc("operator_treasury_summary", { p_month: `${month}-01` }),
      client.rpc("operator_cash_forecast"),
      client.rpc("monthly_closing_by_store", { p_month: `${month}-01` }),
      preview ? null : loadTreasuryHorizons(client),
      // Only transfers already completed: an advance still waiting did not leave the account.
      selectAllPages<{ amount_cents: number }>((first, last) =>
        client
          .from("store_payouts")
          .select("amount_cents")
          .eq("status", "completed")
          .gte("completed_at", `${period.from}T00:00:00-03:00`)
          .lte("completed_at", `${period.to}T23:59:59.999999-03:00`)
          .order("id")
          .range(first, last),
      ),
    ]);
  const summary = error ? null : (data as Treasury | null);
  const paidOut = transfers.error || transfers.truncated ? null : transfers.data.reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const monthResult = summary && paidOut !== null ? Number(summary.net_cents) - paidOut - Number(summary.transfer_fees_cents) : null;
  // Face value of the obligations due by month.
  const months = ((forecastError ? [] : (forecast ?? [])) as { month: string; installments_cents: number; agreements_cents: number }[]).map(
    (row) => ({
      key: row.month,
      label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" })
        .format(new Date(`${row.month}T12:00:00Z`))
        .replace(".", ""),
      cents: Number(row.installments_cents) + Number(row.agreements_cents),
    }),
  );
  const top = Math.max(1, ...months.map((point) => point.cents));
  const point = (index: number, cents: number) =>
    `${months.length > 1 ? 14 + (index / (months.length - 1)) * 572 : 300},${Math.round(150 - (cents / top) * 120)}`;
  const line = months.map((entry, index) => `${index ? "L" : "M"}${point(index, entry.cents)}`).join(" ");
  const stores = ((byStore ?? []) as StoreResult[]).sort((a, b) => Number(b.received_cents) - Number(a.received_cents)).slice(0, 8);

  return (
    <>
      <AdminHeading
        eyebrow="Financeiro"
        title="Tesouraria"
        description="Entradas, saídas e compromissos atuais da CredCompras."
        actions={
          <>
            <Link className="btn" href="/operador/financeiro">
              Financeiro
            </Link>
            <Link className="btn btn-primary" href="/operador/repasses">
              Antecipações
            </Link>
          </>
        }
      />
      <div className="otreas-page">
        <AdminHeading
          eyebrow="Financeiro"
          title="Tesouraria"
          description="O caixa da CredCompras no mês: o que entrou dos clientes, o que saiu para as lojas e em tarifas, e o que ainda vai entrar ou sair."
          actions={
            <nav className="otreas-month-nav" aria-label="Navegar por mês">
              <Link className="a2-button is-secondary" href={`/operador/tesouraria?mes=${shiftMonth(month, -1)}`} aria-label="Mês anterior">
                <ChevronLeft size={16} />
              </Link>
              <form method="get">
                <label className="screen-reader-only" htmlFor="treasury-month">
                  Mês
                </label>
                <input id="treasury-month" type="month" name="mes" defaultValue={month} required />
                <button className="a2-button is-primary" type="submit">
                  Ver mês
                </button>
              </form>
              <Link className="a2-button is-secondary" href={`/operador/tesouraria?mes=${shiftMonth(month, 1)}`} aria-label="Próximo mês">
                <ChevronRight size={16} />
              </Link>
            </nav>
          }
        />
        <p className="otreas-period-note">
          Período: <strong>{monthLabel}</strong>. Acompanhamentos abertos mostram a posição atual.
        </p>

        <section className="otreas-summary" aria-label="Resultado financeiro do mês">
          <AdminPanel title="Saldo do mês" description={`${monthLabel} · o que entrou menos o que saiu`} className="otreas-result">
            <strong className="otreas-total">{monthResult !== null ? formatCents(monthResult) : "Indisponível"}</strong>
            <dl>
              <div>
                <dt>+ Entrou dos clientes (já sem tarifas)</dt>
                <dd>{summary ? formatCents(Number(summary.net_cents)) : "—"}</dd>
              </div>
              <div>
                <dt>− Saiu para as lojas</dt>
                <dd>{paidOut !== null ? formatCents(paidOut) : "—"}</dd>
              </div>
              <div>
                <dt>− Saiu em tarifas de transferência</dt>
                <dd>{summary ? formatCents(Number(summary.transfer_fees_cents)) : "—"}</dd>
              </div>
            </dl>
            <small>Antes de estornos, registrados no Fechamento. O saldo geral do Asaas fica fora deste cálculo.</small>
            {paidOut === null && <AdminAlert tone="warning">Não foi possível consultar as transferências do mês.</AdminAlert>}
          </AdminPanel>
          <AdminPanel title="Outros números do mês" description="Para conferir o saldo ao lado">
            <AdminMetrics>
              <AdminMetric
                label="Recebido dos clientes (antes das tarifas)"
                value={summary ? formatCents(Number(summary.received_cents)) : "Indisponível"}
                hint={monthLabel}
              />
              <AdminMetric
                label="Ainda vamos pagar às lojas"
                value={summary ? formatCents(Number(summary.committed_payouts_cents)) : "Indisponível"}
                hint="Hoje, somando todos os meses"
              />
              <AdminMetric
                label="Despesas previstas"
                value={summary ? formatCents(Number(summary.expenses_planned_cents)) : "Indisponível"}
                hint={monthLabel}
              />
            </AdminMetrics>
            <div className="otreas-links">
              <Link href={`/operador/movimentacoes?tipo=recebimentos&mes=${month}`}>Recebimentos</Link>
              <Link href="/operador/repasses">Antecipações</Link>
              <Link href={`/operador/custos?mes=${month}`}>Custos</Link>
            </div>
          </AdminPanel>
        </section>

        <TreasuryHorizonPanel projection={projection} preview={preview} />

        {!summary ? (
          <AdminAlert tone="danger">Não foi possível consultar os registros internos.</AdminAlert>
        ) : (
          <>
            <div className="otreas-columns">
              <AdminPanel
                title={`Recebimentos · ${monthLabel}`}
                description={`${formatCents(Number(summary.received_cents))} brutos registrados em produção`}
              >
                <ul className="otreas-breakdown">
                  <li>
                    <span>Líquido para a CredCompras</span>
                    <div className="otreas-track">
                      <i
                        style={{
                          width: `${Number(summary.received_cents) > 0 ? (Number(summary.net_cents) / Number(summary.received_cents)) * 100 : 0}%`,
                        }}
                      />
                    </div>
                    <strong>{formatCents(Number(summary.net_cents))}</strong>
                  </li>
                  <li>
                    <span>Tarifas dos recebimentos</span>
                    <div className="otreas-track">
                      <i
                        style={{
                          width: `${Number(summary.received_cents) > 0 ? (Number(summary.receipt_fees_cents) / Number(summary.received_cents)) * 100 : 0}%`,
                        }}
                      />
                    </div>
                    <strong>{formatCents(Number(summary.receipt_fees_cents))}</strong>
                  </li>
                </ul>
                <p className="otreas-note">
                  <Link href={`/operador/movimentacoes?tipo=tarifas&mes=${month}`}>Tarifas de transferência</Link>:{" "}
                  {formatCents(Number(summary.transfer_fees_cents))} · total de tarifas: {formatCents(Number(summary.fees_cents))}.
                </p>
              </AdminPanel>
              <AdminPanel title="Operações aguardando o provedor" description="Acompanhe o que o Asaas ainda não confirmou">
                <ul className="otreas-provider-list">
                  <li>
                    <Link href="/operador/conciliacao?tipo=asaas_operation_uncertain">
                      <span>
                        <strong>Operações incertas</strong>
                        <small>Investigar na Conciliação</small>
                      </span>
                      <AdminBadge tone={Number(summary.pending_operations) ? "warning" : "success"}>
                        {Number(summary.pending_operations)}
                      </AdminBadge>
                    </Link>
                  </li>
                  <li>
                    <Link href="/operador/repasses?filtro=processando">
                      <span>
                        <strong>Transferências em acompanhamento</strong>
                        <small>Conferir em Antecipações</small>
                      </span>
                      <AdminBadge tone={Number(summary.pending_transfers) ? "warning" : "success"}>
                        {Number(summary.pending_transfers)}
                      </AdminBadge>
                    </Link>
                  </li>
                </ul>
              </AdminPanel>
            </div>

            <AdminPanel
              title="O que ainda vai entrar ou sair"
              description="Previsões de hoje; mudam quando o banco confirma ou a conciliação corrige"
            >
              <AdminMetrics>
                <Link className="otreas-commitment" href="/operador/repasses">
                  <span>Antecipações a enviar</span>
                  <strong>{formatCents(Number(summary.committed_payouts_cents))}</strong>
                  <small>A aprovar, na fila, enviando ou com falha</small>
                </Link>
                <Link className="otreas-commitment" href={`/operador/custos?mes=${month}`}>
                  <span>Despesas previstas</span>
                  <strong>{formatCents(Number(summary.expenses_planned_cents))}</strong>
                  <small>Lançadas em Custos para {monthLabel}</small>
                </Link>
                <Link className="otreas-commitment" href="/operador/cobrancas">
                  <span>Cobranças a receber</span>
                  <strong>{formatCents(Number(summary.charges_cents))}</strong>
                  <small>Criadas no Asaas, ainda sem recebimento</small>
                </Link>
              </AdminMetrics>
              <p className="otreas-note">Tarifas e despesas são da CredCompras e não reduzem o valor de antecipação da loja.</p>
            </AdminPanel>
          </>
        )}

        <details className="a2-panel otreas-calendar">
          <summary>Vencimentos futuros</summary>
          <p>Valores nominais de parcelas e acordos por mês de vencimento.</p>
          {months.length > 0 ? (
            <>
              <svg
                className="otreas-line"
                viewBox="0 0 600 170"
                role="img"
                aria-label={`Vencimentos: ${months.map((entry) => `${entry.label} ${formatCents(entry.cents)}`).join(", ")}`}
              >
                <path
                  d={`${line} L${point(months.length - 1, 0).split(",")[0]},150 L${point(0, 0).split(",")[0]},150 Z`}
                  className="otreas-area"
                />
                <path d={line} className="otreas-stroke" />
                {months.map((entry, index) => (
                  <circle
                    key={entry.key}
                    cx={point(index, entry.cents).split(",")[0]}
                    cy={point(index, entry.cents).split(",")[1]}
                    r={index === 0 ? 5 : 3}
                    className={index === 0 ? "otreas-now" : "otreas-dot"}
                  />
                ))}
              </svg>
              <ol className="otreas-axis">
                {months.map((entry) => (
                  <li key={entry.key}>
                    <b>{entry.label}</b>
                    <span>{formatCents(entry.cents)}</span>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <AdminEmpty
              title={forecastError ? "Calendário temporariamente indisponível" : "Sem vencimentos futuros"}
              description={forecastError ? "Tente consultar novamente mais tarde." : "Não há parcelas previstas para os próximos meses."}
            />
          )}
        </details>

        <AdminPanel
          title={`Recebido por loja · ${monthLabel}`}
          description="Por loja: recebido dos clientes, antecipado à loja e o que ficou para a CredCompras (resultado)"
          actions={
            <Link className="a2-button is-secondary" href={`/operador/fechamento?mes=${month}`}>
              Abrir fechamento
            </Link>
          }
        >
          {byStoreError ? (
            <AdminAlert tone="warning">Os recebimentos por loja estão indisponíveis.</AdminAlert>
          ) : stores.length === 0 ? (
            <AdminEmpty title="Nenhum recebimento neste mês" />
          ) : (
            <AdminTable label="Recebimentos por loja">
              <thead>
                <tr>
                  <th>Loja</th>
                  <th>Recebido</th>
                  <th>Antecipado</th>
                  <th>Resultado</th>
                </tr>
              </thead>
              <tbody>
                {stores.map((row) => (
                  <tr key={row.store_id}>
                    <th scope="row">
                      <Link href={`/operador/lojas/${row.store_id}`}>{row.name}</Link>
                    </th>
                    <td>{formatCents(Number(row.received_cents))}</td>
                    <td>{formatCents(Number(row.payouts_cents))}</td>
                    <td>
                      <strong>{formatCents(Number(row.result_cents))}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </AdminTable>
          )}
        </AdminPanel>

        <AdminPanel title="Acessos rápidos" className="otreas-shortcuts">
          <nav>
            <Link href={`/operador/fechamento?mes=${month}`}>Fechamento mensal</Link>
            <Link href={`/operador/custos?mes=${month}`}>Custos operacionais</Link>
            <Link href="/operador/cobranca-hoje">Cobrança de hoje</Link>
          </nav>
        </AdminPanel>
      </div>
    </>
  );
}
