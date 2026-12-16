import Link from "next/link";
import { Suspense } from "react";
import { setOperationGoal } from "@/app/actions/wave3";
import { AdminAlert, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { closingLines, type Closing } from "@/lib/operator/closing";
import { closingReceivedCents, closingResultCents, shiftMonth, variationPercent } from "@/lib/operator/finance-view";
import { operatorMonthRange } from "@/lib/operator-modules";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { ClosingReconciliation } from "./closing-reconciliation";

type StoreResult = { store_id: string; name: string; received_cents: number; payouts_cents: number; commission_cents: number; fees_cents: number; result_cents: number };

export default async function MonthlyClosingPage({ searchParams }: { searchParams: Promise<{ mes?: string; meta?: string; erro?: string; conferencia?: string; registros?: string; pagina_conferencia?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const current = todayInBrazil().slice(0, 7);
  const query = await searchParams;
  const requested = query.mes;
  const month = requested && requested >= "2020-01" && requested <= current && operatorMonthRange(requested) ? requested : current;
  const previous = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const lastDay = operatorMonthRange(month)!.to;
  const [{ data: writeOffRows, error: writeOffError }, { data, error }, { data: byStore, error: byStoreError }, { data: forecast, error: forecastError }, { data: goalRow }, { data: previousData, error: previousError }] = await Promise.all([
    client.rpc("write_off_summary", { p_from: `${month}-01`, p_to: lastDay }), client.rpc("monthly_closing", { p_month: `${month}-01` }),
    client.rpc("monthly_closing_by_store", { p_month: `${month}-01` }), client.rpc("operator_cash_forecast"),
    client.from("platform_settings").select("operation_goal_cents").eq("singleton", true).maybeSingle(), client.rpc("monthly_closing", { p_month: `${previous}-01` }),
  ]);
  const cash = (forecast ?? []) as { month: string; installments_cents: number; agreements_cents: number; overdue_cents: number }[];
  const closing = error ? null : data as Closing | null;
  const before = previousError ? null : previousData as Closing | null;
  const writeOff = ((writeOffRows ?? []) as { written_off_count: number; written_off_cents: number; open_cents: number; recovered_count: number; recovered_cents: number }[])[0];
  const stores = (byStore ?? []) as StoreResult[];
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const shortLabel = (key: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${key}-15T12:00:00Z`));
  const result = closing ? closingResultCents(closing) : 0;
  const auditHref = `/operador/auditoria?${new URLSearchParams({ grupo: "dinheiro", foco: "correcoes", de: `${month}-01`, ate: lastDay })}`;
  const ledgerHref = `/operador/movimentacoes?${new URLSearchParams({ tipo: "transferencias", mes: month })}`;
  const variation = month < current && closing && before ? variationPercent(result, closingResultCents(before)) : null;
  const formatMonth = (key: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${key}T12:00:00Z`)).replace(".", "");

  return <AdminScreen>
    <AdminHeading eyebrow="Financeiro" title="Fechamento mensal" description={`Demonstrativo e conciliação de ${label}.`} actions={<>
      {canFinance && <Link className="a2-button" href="#conferencia">Conferir registros</Link>}
      <Link className="a2-button" href={auditHref}>Ver correções</Link>
      {closing && <a className="a2-button is-primary" href={`/operador/fechamento/exportar?mes=${month}`}>Baixar demonstrativo CSV</a>}
    </>} />
    <AdminPanel title="Selecionar mês" description={month === current ? "Mês em andamento; os registros podem mudar." : "Consulte o fechamento de outro mês."}>
      <div className="a2-month-controls"><div>{month > "2020-01" && <Link className="a2-button" href={`/operador/fechamento?mes=${previous}`}>← {shortLabel(previous)}</Link>}</div>
        <form className="a2-filter-form" method="get"><label className="a2-field" htmlFor="closing-month"><span>Mês do fechamento</span><input id="closing-month" type="month" name="mes" defaultValue={month} min="2020-01" max={current} /></label><button className="a2-button is-primary" type="submit">Ver mês</button></form>
        <div>{month < current ? <Link className="a2-button" href={`/operador/fechamento?mes=${next}`}>{shortLabel(next)} →</Link> : <span className="a2-badge is-info">Mês atual</span>}</div>
      </div>
      {month !== current && <Link className="a2-text-link" href="/operador/fechamento">Voltar ao mês atual</Link>}
    </AdminPanel>
    {canFinance && <Suspense fallback={<AdminAlert tone="info">Carregando conferência do mês…</AdminAlert>}><ClosingReconciliation month={month} category={query.conferencia} showAll={query.registros} page={query.pagina_conferencia} /></Suspense>}
    {error || !closing ? <AdminAlert tone="danger">{error?.code === "42501" ? "O fechamento é restrito ao financeiro e à administração." : "Não foi possível calcular o fechamento."}</AdminAlert> : <>
      <AdminMetrics>
        <AdminMetric label="Resultado bruto" value={formatCents(result)} hint={month === current ? "Parcial do mês atual" : previousError ? "Comparação indisponível" : variation === null ? "Sem base de comparação" : `${variation >= 0 ? "+" : ""}${variation}% sobre ${shortLabel(previous)}`} />
        <AdminMetric label="Recebido líquido de clientes" value={formatCents(closingReceivedCents(closing))} hint="Recebimentos menos estornos conciliados" />
        <AdminMetric label="Antecipações geradas" value={formatCents(Number(closing.payouts_generated_cents))} hint="Pela data em que foram geradas" />
        <AdminMetric label="Antecipações enviadas" value={formatCents(Number(closing.payouts_completed_cents))} hint="Pela data de confirmação do Pix" />
      </AdminMetrics>
      <div className="a2-two-column">
        <AdminPanel title={`Demonstrativo · ${label}`} description="Valores registrados no mês, com as respectivas origens.">
          <AdminTable label={`Demonstrativo de ${label}`}><thead><tr><th>Item</th><th>Valor</th><th>Detalhe</th></tr></thead><tbody>{closingLines(closing).map(([name, cents, note]) => <tr key={name}><th scope="row">{name.trim()}</th><td>{formatCents(cents)}</td><td>{note ?? "—"}</td></tr>)}</tbody></AdminTable>
        </AdminPanel>
        <AdminPanel title="Baixas contábeis" description="Parcelas vencidas há 90 dias ou mais. A dívida permanece em aberto e pode ser cobrada.">
          {writeOffError ? <AdminAlert tone="danger">Não foi possível carregar as baixas como perda.</AdminAlert> : writeOff ? <AdminTable label="Resumo das baixas contábeis"><thead><tr><th>Indicador</th><th>Valor</th><th>Detalhe</th></tr></thead><tbody>
            <tr><th scope="row">Baixado como perda no mês</th><td>{formatCents(Number(writeOff.written_off_cents))}</td><td>{Number(writeOff.written_off_count)} parcela(s)</td></tr>
            <tr><th scope="row">Perdas ainda em aberto</th><td>{formatCents(Number(writeOff.open_cents))}</td><td>Saldo atual não pago</td></tr>
            <tr><th scope="row">Recuperado após a baixa no mês</th><td>{formatCents(Number(writeOff.recovered_cents))}</td><td>{Number(writeOff.recovered_count)} parcela(s)</td></tr>
          </tbody></AdminTable> : <AdminEmpty title="Sem baixas de perda neste mês" />}
        </AdminPanel>
      </div>
      <AdminPanel title="Resultado por loja" description="Recebimentos líquidos de estornos, antecipações, comissões e mensalidades.">
        {byStoreError ? <AdminAlert tone="danger">Não foi possível carregar o resultado por loja.</AdminAlert> : stores.length === 0 ? <AdminEmpty title="Nenhuma loja teve movimento neste mês" /> : <AdminTable label="Fechamento mensal por loja"><thead><tr><th>Loja</th><th>Recebido líquido</th><th>Antecipações</th><th>Comissão</th><th>Mensalidades</th><th>Resultado</th></tr></thead><tbody>{stores.map((row) => <tr key={row.store_id}><td><Link className="a2-text-link" href={`/operador/lojas/${row.store_id}`}>{row.name}</Link></td><td>{formatCents(Number(row.received_cents))}</td><td>{formatCents(Number(row.payouts_cents))}</td><td>{formatCents(Number(row.commission_cents))}</td><td>{formatCents(Number(row.fees_cents))}</td><td>{formatCents(Number(row.result_cents))}</td></tr>)}</tbody></AdminTable>}
      </AdminPanel>
      {(forecastError || cash.length > 0) && <AdminPanel title="Previsão de caixa · próximos 12 meses" description="Projeção bruta se os clientes pagarem em dia.">
        {forecastError ? <AdminAlert tone="danger">Não foi possível calcular a projeção.</AdminAlert> : <AdminTable label="Previsão de parcelas e acordos"><thead><tr><th>Mês</th><th>Parcelas previstas</th><th>Acordos previstos</th><th>Total previsto</th></tr></thead><tbody>{cash.map((row) => <tr key={row.month}><td>{formatMonth(row.month)}</td><td>{formatCents(Number(row.installments_cents))}</td><td>{formatCents(Number(row.agreements_cents))}</td><td>{formatCents(Number(row.installments_cents) + Number(row.agreements_cents))}</td></tr>)}</tbody></AdminTable>}
      </AdminPanel>}
    </>}
    {query.meta && <AdminAlert tone="success">Meta mensal salva.</AdminAlert>}
    {query.erro === "meta" && <AdminAlert tone="danger">Não foi possível salvar a meta. Informe um valor como 100.000,00.</AdminAlert>}
    {query.erro === "permissao" && <AdminAlert tone="danger">Somente administradores podem alterar a meta mensal.</AdminAlert>}
    {operatorCan(membership.operator_role, "admin") && <AdminPanel title="Meta mensal" description="A meta aparece nos Indicadores da operação e não altera o cálculo do fechamento.">
      <form action={setOperationGoal} className="a2-form"><label className="a2-field" htmlFor="operation-goal"><span>Meta de vendas (R$)</span><input id="operation-goal" name="goal" inputMode="decimal" defaultValue={goalRow?.operation_goal_cents ? (Number(goalRow.operation_goal_cents) / 100).toFixed(2).replace(".", ",") : ""} placeholder="100.000,00" /></label><button className="a2-button is-primary" type="submit">Salvar meta</button></form>
    </AdminPanel>}
    <AdminPanel title="Acessos relacionados"><div className="a2-settings-grid">
      {canFinance && <><Link className="a2-settings-link" href={`/operador/custos?mes=${month}`}><span><strong>Custos operacionais</strong><small>Despesas e tarifas desta competência.</small></span></Link><Link className="a2-settings-link" href={`/operador/tesouraria?mes=${month}`}><span><strong>Tesouraria</strong><small>Entradas, saídas e compromissos atuais.</small></span></Link></>}
      <Link className="a2-settings-link" href="/operador/vencidas"><span><strong>Parcelas vencidas</strong><small>Veja atrasos e baixas como perda.</small></span></Link><Link className="a2-settings-link" href={ledgerHref}><span><strong>Movimentações de transferência</strong><small>Consulte os repasses deste mês.</small></span></Link>
    </div></AdminPanel>
    <p className="a2-muted">O resultado bruto considera recebimentos, antecipações geradas às lojas e mensalidades. Tarifas bancárias aparecem na conferência do mês.</p>
  </AdminScreen>;
}
