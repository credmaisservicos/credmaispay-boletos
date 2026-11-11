import { MonthBars } from "@/components/month-bars";
import { Download } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { closingLines, type Closing } from "@/lib/operator/closing";
import { Waterfall } from "@/components/charts";
import { setOperationGoal } from "@/app/actions/wave3";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

/** Monthly closing for the accountant: what came in, what went to stores, fees and delinquency. */
export default async function MonthlyClosingPage({ searchParams }: { searchParams: Promise<{ mes?: string; meta?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const current = todayInBrazil().slice(0, 7);
  const query = await searchParams;
  const requested = query.mes;
  const month = requested && /^\d{4}-\d{2}$/.test(requested) ? requested : current;
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const [{ data: writeOffRows }, { data, error }, { data: byStore }, { data: forecast }, { data: goalRow }] = await Promise.all([client.rpc("write_off_summary", { p_from: `${month}-01`, p_to: lastDay }),client.rpc("monthly_closing", { p_month: `${month}-01` }), client.rpc("monthly_closing_by_store", { p_month: `${month}-01` }), client.rpc("operator_cash_forecast"), client.from("platform_settings").select("operation_goal_cents").eq("singleton", true).maybeSingle()]);
  const cash = (forecast ?? []) as { month: string; installments_cents: number; agreements_cents: number; overdue_cents: number }[];
  const closing = data as Closing | null;
  const writeOff = ((writeOffRows ?? []) as { written_off_count: number; written_off_cents: number; open_cents: number; recovered_count: number; recovered_cents: number }[])[0];
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança e financeiro</p><h1>Fechamento de {label}</h1><p>Entradas e saídas do mês para conferência e para o contador.</p></div>
      <div className="inline-actions">
        <form method="get" className="inline-actions"><input type="month" name="mes" defaultValue={month} max={current} className="month-input" aria-label="Mês do fechamento" /><button className="button-secondary" type="submit">Ver mês</button></form>
        <a className="button-secondary" href={`/operador/fechamento/exportar?mes=${month}`}><Download size={14} /> Exportar CSV</a>
      </div></div>
    {error || !closing ? <ErrorNote>{error?.code === "42501" ? "O fechamento é do financeiro ou do administrador." : "Não foi possível calcular o fechamento."}</ErrorNote>
      : <><div className="closing-band">
        <section className="panel"><Waterfall title="Como o resultado se forma" caption={label} format={formatCents} steps={[
          { label: "Parcelas", value: Number(closing.installments_cents) },
          { label: "Entradas", value: Number(closing.entries_cents) },
          { label: "Acordos", value: Number(closing.agreements_cents) },
          { label: "Antecipações", value: -Number(closing.payouts_generated_cents) },
          { label: "Mensalidades", value: Number(closing.fees_cents) },
          { label: "Resultado", value: Number(closing.installments_cents) + Number(closing.entries_cents) + Number(closing.agreements_cents) - Number(closing.payouts_generated_cents) + Number(closing.fees_cents), total: true },
        ]} /></section>
        <section className="panel closing-facts"><h2>Para o contador</h2><dl className="inbox-facts">
          <div><dt>Vendas no mês</dt><dd>{formatCents(Number(closing.sales_cents))}</dd></div>
          <div><dt>Comissão retida</dt><dd>{formatCents(Number(closing.commission_cents))}</dd></div>
          <div><dt>Multa e juros recebidos</dt><dd>{formatCents(Number(closing.late_charges_cents))}</dd></div>
          <div><dt>Vencido hoje</dt><dd className={Number(closing.overdue_cents) ? "is-hot" : undefined}>{formatCents(Number(closing.overdue_cents))}</dd></div>
        </dl><p className="form-microcopy">O demonstrativo completo está abaixo e no CSV.</p></section>
      </div>
      <section className="panel"><h2 className="closing-title">Demonstrativo do mês</h2><table className="closing-table"><tbody>
        {closingLines(closing).map(([name, cents, note]) => <tr key={name} className={name.startsWith("  ") ? "is-sub" : name.startsWith("Resultado") || name.startsWith("Total") ? "is-total" : ""}>
          <th scope="row">{name.trim()}</th><td className={cents < 0 ? "is-negative" : ""}>{formatCents(cents)}</td><td><small>{note ?? ""}</small></td>
        </tr>)}
      </tbody></table></section></>}
    {writeOff && <section className="panel mt-3">
      <div className="panel-header"><div><h2>Perdas (baixas contábeis)</h2><p>Parcelas vencidas há 90 dias ou mais marcadas como perda. A dívida continua em aberto e pode ser cobrada.</p></div></div>
      <table className="closing-table"><tbody>
        <tr><th scope="row">Baixado como perda no mês</th><td>{formatCents(Number(writeOff.written_off_cents))}</td><td><small>{Number(writeOff.written_off_count)} parcela(s)</small></td></tr>
        <tr><th scope="row">Perdas ainda em aberto (todas)</th><td>{formatCents(Number(writeOff.open_cents))}</td><td><small>saldo atual das parcelas baixadas e não pagas</small></td></tr>
        <tr><th scope="row">Recuperado após a baixa no mês</th><td>{formatCents(Number(writeOff.recovered_cents))}</td><td><small>{Number(writeOff.recovered_count)} parcela(s) paga(s) depois da baixa</small></td></tr>
      </tbody></table>
    </section>}
    {((byStore ?? []) as { store_id: string; name: string; received_cents: number; payouts_cents: number; commission_cents: number; fees_cents: number; result_cents: number }[]).length > 0 && <section className="panel mt-3">
      <div className="panel-header"><div><h2>Resultado por loja</h2><p>Recebido, antecipado, comissão e mensalidade de cada loja no mês</p></div></div>
      <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[720px]"><thead><tr><th>Loja</th><th>Recebido</th><th>Antecipações</th><th>Comissão</th><th>Mensalidades</th><th>Resultado</th></tr></thead><tbody>
        {((byStore ?? []) as { store_id: string; name: string; received_cents: number; payouts_cents: number; commission_cents: number; fees_cents: number; result_cents: number }[]).map((row) => <tr key={row.store_id}><td>{row.name}<small className="md:!hidden">Resultado <strong>{formatCents(Number(row.result_cents))}</strong> · recebido {formatCents(Number(row.received_cents))}</small></td><td>{formatCents(Number(row.received_cents))}</td><td>{formatCents(Number(row.payouts_cents))}</td><td>{formatCents(Number(row.commission_cents))}</td><td>{formatCents(Number(row.fees_cents))}</td><td className="font-bold">{formatCents(Number(row.result_cents))}</td></tr>)}
      </tbody></table></div></section>}
    {cash.length > 0 && <section className="panel mt-3">
      <div className="panel-header"><div><h2>Fluxo de caixa projetado</h2><p>O que deve entrar nos próximos 12 meses se os clientes pagarem em dia (valores brutos)</p></div></div>
      <div className="px-4 pb-4"><MonthBars title="Previsto por mês" caption="Parcelas e acordos com vencimento em cada mês" points={cash.map((row) => { const total = Number(row.installments_cents) + Number(row.agreements_cents); return { key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month}T12:00:00Z`)).replace(".", ""), value: total, display: formatCents(total) }; })} /></div>
    </section>}
    {query.meta && <div className="info-banner mt-3" role="status">Meta mensal salva.</div>}
    {query.erro === "meta" && <div className="form-error mt-3" role="alert">Não foi possível salvar a meta. Use um valor como 100.000,00.</div>}
    {query.erro === "permissao" && <div className="form-error mt-3" role="alert">Só administradores mudam a meta mensal.</div>}
    {operatorCan(membership.operator_role ?? "admin", "admin") && <form action={setOperationGoal} className="detail-card target-form mt-3">
      <label htmlFor="op-goal">Meta mensal de vendas da operação (R$)</label>
      <input id="op-goal" name="goal" inputMode="decimal" defaultValue={goalRow?.operation_goal_cents ? (Number(goalRow.operation_goal_cents) / 100).toFixed(2).replace(".", ",") : ""} placeholder="ex.: 100.000,00" />
      <button className="button-secondary" type="submit">Salvar meta</button>
      <small className="form-microcopy">Aparece em Indicadores para acompanhar o mês. Deixe vazio para não usar meta.</small>
    </form>}
    <p className="page-footnote">Valores pelo dia em que o pagamento foi registrado (horário de Brasília). Resultado bruto = recebido dos clientes − antecipações geradas às lojas + mensalidades; não inclui impostos nem tarifas bancárias.</p>
  </div>;
}
