import Link from "next/link";
import { MonthBars } from "@/components/month-bars";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { closingLines, type Closing } from "@/lib/operator/closing";
import { closingResultCents, shiftMonth, variationPercent } from "@/lib/operator/finance-view";
import { Waterfall } from "@/components/charts";
import { setOperationGoal } from "@/app/actions/wave3";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import "./fechamento.css";

type StoreResult = { store_id: string; name: string; received_cents: number; payouts_cents: number; commission_cents: number; fees_cents: number; result_cents: number };

/** Monthly closing for the accountant: what came in, what went to stores, fees and delinquency. A report with fixed period filters. */
export default async function MonthlyClosingPage({ searchParams }: { searchParams: Promise<{ mes?: string; meta?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const current = todayInBrazil().slice(0, 7);
  const query = await searchParams;
  const requested = query.mes;
  const month = requested && /^\d{4}-\d{2}$/.test(requested) ? requested : current;
  const previous = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const [{ data: writeOffRows }, { data, error }, { data: byStore }, { data: forecast }, { data: goalRow }, { data: previousData }] = await Promise.all([client.rpc("write_off_summary", { p_from: `${month}-01`, p_to: lastDay }),client.rpc("monthly_closing", { p_month: `${month}-01` }), client.rpc("monthly_closing_by_store", { p_month: `${month}-01` }), client.rpc("operator_cash_forecast"), client.from("platform_settings").select("operation_goal_cents").eq("singleton", true).maybeSingle(), client.rpc("monthly_closing", { p_month: `${previous}-01` })]);
  const cash = (forecast ?? []) as { month: string; installments_cents: number; agreements_cents: number; overdue_cents: number }[];
  const closing = data as Closing | null;
  const before = previousData as Closing | null;
  const writeOff = ((writeOffRows ?? []) as { written_off_count: number; written_off_cents: number; open_cents: number; recovered_count: number; recovered_cents: number }[])[0];
  const stores = (byStore ?? []) as StoreResult[];
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const shortLabel = (key: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${key}-15T12:00:00Z`));
  const result = closing ? closingResultCents(closing) : 0;
  const variation = closing && before ? variationPercent(result, closingResultCents(before)) : null;
  const storeMax = Math.max(1, ...stores.map((row) => Math.abs(Number(row.result_cents))));

  return <div className="page-content ob-page fc-page">
    <header className="ob-hello">
      <div><p>Entradas e saídas do mês para conferência e para o contador.</p><h1>Fechamento de {label}</h1></div>
      <div className="ob-acts"><a className="ob-btn is-dark" href={`/operador/fechamento/exportar?mes=${month}`}><Download size={14} aria-hidden="true" /> Exportar CSV</a></div>
    </header>
    <nav className="ob-card fc-bar" aria-label="Período do fechamento">
      <Link className="ob-btn" href={`/operador/fechamento?mes=${previous}`}><ChevronLeft size={16} aria-hidden="true" /> {shortLabel(previous)}</Link>
      <form method="get" className="fc-month"><label htmlFor="fc-month">Mês do fechamento</label><input id="fc-month" type="month" name="mes" defaultValue={month} max={current} className="month-input" /><button className="ob-chip" type="submit">Ver mês</button></form>
      {month < current ? <Link className="ob-btn" href={`/operador/fechamento?mes=${next}`}>{shortLabel(next)} <ChevronRight size={16} aria-hidden="true" /></Link> : <span className="ob-chip is-on">Mês atual</span>}
      {month !== current && <Link className="ob-chip" href="/operador/fechamento">Voltar ao mês atual</Link>}
    </nav>
    {error || !closing ? <ErrorNote>{error?.code === "42501" ? "O fechamento é do financeiro ou do administrador." : "Não foi possível calcular o fechamento."}</ErrorNote>
      : <>
      <div className="fc-hero">
        <section className="ob-card ob-dark" aria-label="Resultado do mês">
          <div className="ob-head"><div><h2>Resultado bruto de {shortLabel(month)}</h2><p>recebido − antecipações + mensalidades</p></div></div>
          <strong className="ob-big"><CountUp value={result} format="brl" /></strong>
          <p className="ob-label">{variation === null ? `Sem resultado em ${shortLabel(previous)} para comparar.` : `${variation >= 0 ? "+" : ""}${variation}% sobre ${shortLabel(previous)} (${formatCents(before ? closingResultCents(before) : 0)})`}</p>
        </section>
        <section className="ob-card fc-facts" aria-label="Para o contador">
          <dl><div><dt>Vendas no mês</dt><dd>{formatCents(Number(closing.sales_cents))}</dd></div>
            <div><dt>Comissão retida</dt><dd>{formatCents(Number(closing.commission_cents))}</dd></div>
            <div><dt>Multa e juros recebidos</dt><dd>{formatCents(Number(closing.late_charges_cents))}</dd></div>
            <div className={Number(closing.overdue_cents) ? "is-hot" : undefined}><dt>Vencido hoje</dt><dd>{formatCents(Number(closing.overdue_cents))}</dd></div></dl>
        </section>
      </div>
      <section className="ob-card fc-chart"><Waterfall title="Como o resultado se forma" caption={label} format={formatCents} steps={[
        { label: "Parcelas", value: Number(closing.installments_cents) },
        { label: "Entradas", value: Number(closing.entries_cents) },
        { label: "Acordos", value: Number(closing.agreements_cents) },
        { label: "Antecipações", value: -Number(closing.payouts_generated_cents) },
        { label: "Mensalidades", value: Number(closing.fees_cents) },
        { label: "Resultado", value: result, total: true },
      ]} /></section>
      <div className="fc-break">
        <section className="ob-card"><div className="ob-head"><div><h2>Demonstrativo do mês</h2><p>O mesmo conteúdo do CSV</p></div></div><table className="fc-table"><tbody>
          {closingLines(closing).map(([name, cents, note]) => <tr key={name} className={name.startsWith("  ") ? "is-sub" : name.startsWith("Resultado") || name.startsWith("Total") ? "is-total" : ""}>
            <th scope="row">{name.trim()}</th><td className={cents < 0 ? "is-negative" : ""}>{formatCents(cents)}</td><td><small>{note ?? ""}</small></td>
          </tr>)}
        </tbody></table></section>
        <section className="ob-card"><div className="ob-head"><div><h2>Perdas (baixas contábeis)</h2><p>Parcelas vencidas há 90 dias ou mais marcadas como perda. A dívida continua em aberto e pode ser cobrada.</p></div></div>
          {writeOff ? <table className="fc-table"><tbody>
            <tr><th scope="row">Baixado como perda no mês</th><td>{formatCents(Number(writeOff.written_off_cents))}</td><td><small>{Number(writeOff.written_off_count)} parcela(s)</small></td></tr>
            <tr><th scope="row">Perdas ainda em aberto (todas)</th><td>{formatCents(Number(writeOff.open_cents))}</td><td><small>saldo atual das parcelas baixadas e não pagas</small></td></tr>
            <tr><th scope="row">Recuperado após a baixa no mês</th><td>{formatCents(Number(writeOff.recovered_cents))}</td><td><small>{Number(writeOff.recovered_count)} parcela(s) paga(s) depois da baixa</small></td></tr>
          </tbody></table> : <p className="ob-ghost">Sem dados de perdas para este mês. Quando uma parcela for baixada como perda em Vencidas, ela entra aqui.</p>}
        </section>
      </div></>}
    <section className="ob-card">
      <div className="ob-head"><div><h2>Resultado por loja</h2><p>Recebido, antecipado, comissão e mensalidade de cada loja no mês</p></div></div>
      {stores.length === 0 ? <p className="ob-ghost">Nenhuma loja com movimento neste mês.</p> : <div className="fc-scroll"><table className="fc-stores"><thead><tr><th>Loja</th><th>Recebido</th><th>Antecipações</th><th>Comissão</th><th>Mensalidades</th><th>Resultado</th></tr></thead><tbody>
        {stores.map((row) => <tr key={row.store_id}><td><Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.name}</Link></td><td>{formatCents(Number(row.received_cents))}</td><td>{formatCents(Number(row.payouts_cents))}</td><td>{formatCents(Number(row.commission_cents))}</td><td>{formatCents(Number(row.fees_cents))}</td><td className="fc-result"><b className={Number(row.result_cents) < 0 ? "is-negative" : undefined}>{formatCents(Number(row.result_cents))}</b><i aria-hidden="true"><u className={`om-grow${Number(row.result_cents) < 0 ? " is-negative" : ""}`} style={{ width: `${Math.abs(Number(row.result_cents)) / storeMax * 100}%` }} /></i></td></tr>)}
      </tbody></table></div>}
    </section>
    {cash.length > 0 && <section className="ob-card">
      <div className="ob-head"><div><h2>Fluxo de caixa projetado</h2><p>O que deve entrar nos próximos 12 meses se os clientes pagarem em dia (valores brutos)</p></div></div>
      <MonthBars title="Previsto por mês" caption="Parcelas e acordos com vencimento em cada mês" points={cash.map((row) => { const total = Number(row.installments_cents) + Number(row.agreements_cents); return { key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month}T12:00:00Z`)).replace(".", ""), value: total, display: formatCents(total) }; })} />
    </section>}
    {query.meta && <div className="info-banner" role="status">Meta mensal salva.</div>}
    {query.erro === "meta" && <ErrorNote>Não foi possível salvar a meta. Use um valor como 100.000,00.</ErrorNote>}
    {query.erro === "permissao" && <ErrorNote>Só administradores mudam a meta mensal.</ErrorNote>}
    {operatorCan(membership.operator_role ?? "admin", "admin") && <form action={setOperationGoal} className="ob-card fc-goal">
      <label htmlFor="op-goal">Meta mensal de vendas da operação (R$)</label>
      <div><input id="op-goal" name="goal" inputMode="decimal" defaultValue={goalRow?.operation_goal_cents ? (Number(goalRow.operation_goal_cents) / 100).toFixed(2).replace(".", ",") : ""} placeholder="ex.: 100.000,00" /><button className="ob-btn is-dark" type="submit">Salvar meta</button></div>
      <small className="ob-label">Aparece em Indicadores para acompanhar o mês. Deixe vazio para não usar meta.</small>
    </form>}
    <p className="ob-quiet">Valores pelo dia em que o pagamento foi registrado (horário de Brasília). Resultado bruto = recebido dos clientes − antecipações geradas às lojas + mensalidades; não inclui impostos nem tarifas bancárias.</p>
  </div>;
}
