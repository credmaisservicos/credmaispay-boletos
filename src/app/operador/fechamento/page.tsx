import { EmptyState } from "@/components/ui/empty-state";
import { DataTable, TableScroll } from "@/components/ui/data-table";
import { PendingSubmit } from "@/components/pending-submit";
import { OperatorRelatedNav } from "@/components/operator/related-nav";
import Link from "next/link";
import { Suspense } from "react";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { operatorMonthRange } from "@/lib/operator-modules";
import { MonthBars } from "@/components/month-bars";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { closingLines, type Closing } from "@/lib/operator/closing";
import { closingReceivedCents, closingResultCents, shiftMonth, variationPercent } from "@/lib/operator/finance-view";
import { Waterfall } from "@/components/charts";
import { setOperationGoal } from "@/app/actions/wave3";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { ClosingReconciliation } from "./closing-reconciliation";
import "./fechamento.css";
type StoreResult = { store_id: string; name: string; received_cents: number; payouts_cents: number; commission_cents: number; fees_cents: number; result_cents: number };

/** Monthly closing for the accountant: what came in, what went to stores, fees and delinquency. A report with fixed period filters. */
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
  const [{ data: writeOffRows, error: writeOffError }, { data, error }, { data: byStore, error: byStoreError }, { data: forecast, error: forecastError }, { data: goalRow }, { data: previousData, error: previousError }] = await Promise.all([client.rpc("write_off_summary", { p_from: `${month}-01`, p_to: lastDay }),client.rpc("monthly_closing", { p_month: `${month}-01` }), client.rpc("monthly_closing_by_store", { p_month: `${month}-01` }), client.rpc("operator_cash_forecast"), client.from("platform_settings").select("operation_goal_cents").eq("singleton", true).maybeSingle(), client.rpc("monthly_closing", { p_month: `${previous}-01` })]);
  const cash = (forecast ?? []) as { month: string; installments_cents: number; agreements_cents: number; overdue_cents: number }[];
  const closing = error ? null : data as Closing | null;
  const before = previousError ? null : previousData as Closing | null;
  const writeOff = ((writeOffRows ?? []) as { written_off_count: number; written_off_cents: number; open_cents: number; recovered_count: number; recovered_cents: number }[])[0];
  const stores = (byStore ?? []) as StoreResult[];
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const shortLabel = (key: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${key}-15T12:00:00Z`));
  const result = closing ? closingResultCents(closing) : 0;
  const auditHref = `/operador/auditoria?${new URLSearchParams({ grupo: "dinheiro", foco: "correcoes", de: `${month}-01`, ate: lastDay })}`;
  const ledgerHref = (type: "transferencias") => `/operador/movimentacoes?${new URLSearchParams({ tipo: type, mes: month })}`;
  const variation = month < current && closing && before ? variationPercent(result, closingResultCents(before)) : null;
  const storeMax = Math.max(1, ...stores.map((row) => Math.abs(Number(row.result_cents))));

  return <div className="page-content ob-page fc-page">
    <FinanceHeading title="Fechamento mensal" description="Confira os registros do mês e exporte o demonstrativo para o contador." backHref="/operador/financeiro" />
    <OperatorRelatedNav current="fechamento" role={membership.operator_role} />
    <nav className="ob-card fc-bar" aria-label="Período e exportação do fechamento">
      {month > "2020-01" && <Link className="ob-btn" href={`/operador/fechamento?mes=${previous}`}><ChevronLeft size={16} aria-hidden="true" /> {shortLabel(previous)}</Link>}
      <form method="get" className="fc-month"><label htmlFor="fc-month">Mês do fechamento</label><input id="fc-month" type="month" name="mes" defaultValue={month} min="2020-01" max={current} className="month-input" /><button className="ob-chip" type="submit">Ver mês</button></form>
      {month < current ? <Link className="ob-btn" href={`/operador/fechamento?mes=${next}`}>{shortLabel(next)} <ChevronRight size={16} aria-hidden="true" /></Link> : <span className="ob-chip is-on">Mês atual</span>}
      {month !== current && <Link className="ob-chip" href="/operador/fechamento">Voltar ao mês atual</Link>}
      {canFinance && <Link className="ob-btn" href="#conferencia">Conferir registros</Link>}
      <Link className="ob-btn" href={auditHref}>Correções registradas no mês</Link>
      {closing && <a className="ob-btn is-dark" href={`/operador/fechamento/exportar?mes=${month}`}><Download size={14} aria-hidden="true" /> Baixar demonstrativo (CSV)</a>}
    </nav>
    {month === current && <p className="ob-quiet">Mês em andamento. Os registros ainda podem mudar.</p>}
    {canFinance && <Suspense fallback={<p role="status" className="ob-quiet">Carregando a conferência do mês…</p>}>
      <ClosingReconciliation month={month} category={query.conferencia} showAll={query.registros} page={query.pagina_conferencia} />
    </Suspense>}
    {error || !closing ? <ErrorNote>{error?.code === "42501" ? "O fechamento é do financeiro ou do administrador." : "Não foi possível calcular o fechamento."}</ErrorNote>
      : <>
      <FinanceSummary label={`Fechamento de ${label}`} metrics={[
        { label: "Resultado bruto", value: formatCents(result), detail: month === current ? "Parcial do mês atual" : previousError ? "Comparação indisponível" : variation === null ? "Sem base de comparação" : `${variation >= 0 ? "+" : ""}${variation}% sobre ${shortLabel(previous)}`, href: "#demonstrativo" },
        { label: "Recebido líquido de clientes", value: formatCents(closingReceivedCents(closing)), detail: "Recebimentos menos estornos conciliados", href: "#demonstrativo" },
        { label: "Antecipações geradas", value: formatCents(Number(closing.payouts_generated_cents)), detail: "Pela data em que foram geradas", href: "#demonstrativo" },
        { label: "Antecipações enviadas", value: formatCents(Number(closing.payouts_completed_cents)), detail: "Pela data em que o Pix foi confirmado", href: canFinance ? ledgerHref("transferencias") : "#demonstrativo" },
      ]} />
      <div className="fc-break">
        <section className="ob-card"><div className="ob-head"><div><h2 id="demonstrativo">Demonstrativo de {label}</h2><p>Recebimentos registrados no mês e antecipações geradas ou efetivamente enviadas.</p></div></div><DataTable caption={`Demonstrativo de ${label}`} className="fc-table"><tbody>
          {closingLines(closing).map(([name, cents, note]) => <tr key={name} className={name.startsWith("  ") ? "is-sub" : name.startsWith("Resultado") || name.startsWith("Total") ? "is-total" : ""}>
            <th scope="row">{name.trim()}</th><td className={cents < 0 ? "is-negative" : ""}>{formatCents(cents)}</td><td><small>{note ?? ""}</small></td>
          </tr>)}
        </tbody></DataTable></section>
        <section className="ob-card"><div className="ob-head"><div><h2>Perdas (baixas contábeis)</h2><p>Parcelas vencidas há 90 dias ou mais marcadas como perda. A dívida continua em aberto e pode ser cobrada.</p></div></div>
          {writeOffError ? <ErrorNote retry>Não foi possível carregar as baixas como perda.</ErrorNote> : writeOff ? <DataTable caption="Perdas contábeis" className="fc-table"><tbody>
            <tr><th scope="row">Baixado como perda no mês</th><td>{formatCents(Number(writeOff.written_off_cents))}</td><td><small>{Number(writeOff.written_off_count)} parcela(s)</small></td></tr>
            <tr><th scope="row">Perdas ainda em aberto (todas)</th><td>{formatCents(Number(writeOff.open_cents))}</td><td><small>saldo atual das parcelas baixadas e não pagas</small></td></tr>
            <tr><th scope="row">Recuperado após a baixa no mês</th><td>{formatCents(Number(writeOff.recovered_cents))}</td><td><small>{Number(writeOff.recovered_count)} parcela(s) paga(s) depois da baixa</small></td></tr>
          </tbody></DataTable> : <EmptyState>Sem dados de perdas para este mês. Quando uma parcela for baixada como perda em Vencidas, ela entra aqui.</EmptyState>}
        </section>
      </div>
      <details className="ob-card ob-fold fc-chart"><summary>Como o resultado se forma</summary><Waterfall title="Como o resultado se forma" caption={label} format={formatCents} steps={[
        { label: "Parcelas", value: Number(closing.installments_cents) },
        { label: "Entradas", value: Number(closing.entries_cents) },
        { label: "Acordos", value: Number(closing.agreements_cents) },
        { label: "Estornos", value: -Number(closing.asaas_refunds_cents ?? 0) },
        { label: "Antecipações", value: -Number(closing.payouts_generated_cents) },
        { label: "Mensalidades", value: Number(closing.fees_cents) },
        { label: "Resultado", value: result, total: true },
      ]} /></details></>}
    <section className="ob-card">
      <div className="ob-head"><div><h2>Resultado por loja</h2><p>Recebimentos líquidos de estornos conciliados, antecipações, comissões e mensalidades do mês.</p></div></div>
      {byStoreError ? <ErrorNote retry>Não foi possível carregar o resultado por loja.</ErrorNote> : stores.length === 0 ? <EmptyState>Nenhuma loja com movimento neste mês.</EmptyState> : <TableScroll label="Resultado por loja" className="fc-scroll"><table className="fc-stores"><thead><tr><th>Loja</th><th>Recebido líquido</th><th>Antecipações</th><th>Comissão</th><th>Mensalidades</th><th>Resultado</th></tr></thead><tbody>
        {stores.map((row) => <tr key={row.store_id}><td><Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.name}</Link></td><td>{formatCents(Number(row.received_cents))}</td><td>{formatCents(Number(row.payouts_cents))}</td><td>{formatCents(Number(row.commission_cents))}</td><td>{formatCents(Number(row.fees_cents))}</td><td className="fc-result"><b className={Number(row.result_cents) < 0 ? "is-negative" : undefined}>{formatCents(Number(row.result_cents))}</b><i aria-hidden="true"><u className={`om-grow${Number(row.result_cents) < 0 ? " is-negative" : ""}`} style={{ width: `${Math.abs(Number(row.result_cents)) / storeMax * 100}%` }} /></i></td></tr>)}
      </tbody></table></TableScroll>}
    </section>
    {(forecastError || cash.length > 0) && <details className="ob-card ob-fold">
      <summary>Fluxo de caixa projetado</summary>
      <p className="ob-quiet">Previsão bruta para os próximos 12 meses se os clientes pagarem em dia.</p>
      {forecastError ? <ErrorNote retry>Não foi possível calcular a projeção.</ErrorNote> : <MonthBars title="Previsto por mês" caption="Parcelas e acordos com vencimento em cada mês" points={cash.map((row) => { const total = Number(row.installments_cents) + Number(row.agreements_cents); return { key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month}T12:00:00Z`)).replace(".", ""), value: total, display: formatCents(total) }; })} />}
    </details>}
    {query.meta && <div className="info-banner" role="status">Meta mensal salva.</div>}
    {query.erro === "meta" && <ErrorNote>Não foi possível salvar a meta. Use um valor como 100.000,00.</ErrorNote>}
    {query.erro === "permissao" && <ErrorNote>Só administradores mudam a meta mensal.</ErrorNote>}
    {operatorCan(membership.operator_role, "admin") && <details className="ob-card" open={Boolean(query.meta || query.erro === "meta")}>
      <summary className="disclosure-button">Configurar meta mensal</summary>
      <form action={setOperationGoal} className="fc-goal mt-2">
      <label htmlFor="op-goal">Meta mensal de vendas da operação (R$)</label>
      <div><input id="op-goal" name="goal" inputMode="decimal" defaultValue={goalRow?.operation_goal_cents ? (Number(goalRow.operation_goal_cents) / 100).toFixed(2).replace(".", ",") : ""} placeholder="ex.: 100.000,00" /><PendingSubmit className="ob-btn is-dark">Salvar meta</PendingSubmit></div>
      <small className="ob-label">Aparece em Indicadores para acompanhar o mês. Deixe vazio para não usar meta.</small>
    </form></details>}
    <FinanceTools title="Ferramentas do fechamento" items={[
      ...(canFinance ? [
        { label: "Custos operacionais", description: "Confira o efeito de despesas e tarifas na competência.", href: `/operador/custos?mes=${month}` },
        { label: "Tesouraria", description: "Veja o que entrou e saiu pelo crediário e os compromissos atuais.", href: `/operador/tesouraria?mes=${month}` },
      ] : []),
      { label: "Vencidas", description: "Consulte parcelas em atraso e baixas como perda.", href: "/operador/vencidas" },
    ]} />
    <p className="ob-quiet">O demonstrativo usa a data local dos pagamentos registrados. Resultado bruto = recebido dos clientes − antecipações geradas às lojas + mensalidades. As tarifas bancárias aparecem na conferência do mês.</p>
  </div>;
}
