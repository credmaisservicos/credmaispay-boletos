import Link from "next/link";
import { Suspense } from "react";
import { setOperationGoal } from "@/app/actions/wave3";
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
  const month = query.mes && query.mes >= "2020-01" && query.mes <= current && operatorMonthRange(query.mes) ? query.mes : current;
  const previous = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const lastDay = operatorMonthRange(month)!.to;
  const [{ data: writeOffRows, error: writeOffError }, { data, error }, { data: byStore, error: byStoreError }, { data: forecast, error: forecastError }, { data: goalRow }, { data: previousData, error: previousError }] = await Promise.all([
    client.rpc("write_off_summary", { p_from: `${month}-01`, p_to: lastDay }), client.rpc("monthly_closing", { p_month: `${month}-01` }), client.rpc("monthly_closing_by_store", { p_month: `${month}-01` }), client.rpc("operator_cash_forecast"), client.from("platform_settings").select("operation_goal_cents").eq("singleton", true).maybeSingle(), client.rpc("monthly_closing", { p_month: `${previous}-01` }),
  ]);
  const closing = error ? null : data as Closing | null;
  const before = previousError ? null : previousData as Closing | null;
  const writeOff = ((writeOffRows ?? []) as { written_off_count: number; written_off_cents: number; open_cents: number; recovered_count: number; recovered_cents: number }[])[0];
  const stores = (byStore ?? []) as StoreResult[];
  const cash = (forecast ?? []) as { month: string; installments_cents: number; agreements_cents: number }[];
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const shortLabel = (key: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${key}-15T12:00:00Z`));
  const result = closing ? closingResultCents(closing) : 0;
  const variation = month < current && closing && before ? variationPercent(result, closingResultCents(before)) : null;
  const href = (target: string) => `/operador/fechamento?mes=${target}`;
  return <>
    <div className="screen-head"><div className="titles"><div className="eyebrow">Financeiro · Fechamento</div><h1>Fechamento do mês</h1><p className="lede">Demonstrativo e conciliação de {label}. Diferenças precisam de explicação antes de fechar.</p></div><div className="head-actions"><Link className="btn" href={`/operador/fechamento/exportar?mes=${month}`}>Baixar demonstrativo CSV</Link><Link className="btn" href="/operador/conciliacao">Ver conciliação</Link></div></div>
    <div className="card card-pad"><div className="toolbar"><Link className="btn btn-sm" href={href(previous)}>← {shortLabel(previous)}</Link><form method="get" className="toolbar"><label className="field">Mês<input className="input" type="month" name="mes" defaultValue={month} min="2020-01" max={current} /></label><button className="btn btn-primary btn-sm" type="submit">Ver mês</button></form>{month < current ? <Link className="btn btn-sm" href={href(next)}>{shortLabel(next)} →</Link> : <span className="badge b-blue">Mês atual</span>}</div></div>
    {canFinance && <Suspense fallback={<div className="card card-pad"><p className="muted">Carregando conferência do mês…</p></div>}><ClosingReconciliation month={month} category={query.conferencia} showAll={query.registros} page={query.pagina_conferencia} /></Suspense>}
    {error || !closing ? <div className="card card-pad"><p className="muted">Não foi possível calcular o fechamento.</p></div> : <>
      <div className="metrics"><div className="metric"><div className="m-label">Resultado bruto</div><div className="m-value">{formatCents(result)}</div><div className="m-note">{variation === null ? "Sem base de comparação" : `${variation >= 0 ? "+" : ""}${variation}% sobre ${shortLabel(previous)}`}</div></div><div className="metric"><div className="m-label">Recebido líquido de clientes</div><div className="m-value">{formatCents(closingReceivedCents(closing))}</div><div className="m-note">Recebimentos menos estornos conciliados</div></div><div className="metric"><div className="m-label">Antecipaçōes geradas</div><div className="m-value">{formatCents(Number(closing.payouts_generated_cents))}</div></div><div className="metric"><div className="m-label">Antecipaçōes enviadas</div><div className="m-value">{formatCents(Number(closing.payouts_completed_cents))}</div></div></div>
      <div className="grid-main-side"><div className="card"><div className="card-pad"><h2 className="section-title">Demonstrativo · {label}</h2><div className="section-sub">Valores registrados no mês, com suas origens.</div></div><div className="table-wrap"><table className="tbl"><thead><tr><th>Item</th><th className="r">Valor</th><th>Detalhe</th></tr></thead><tbody>{closingLines(closing).map(([name, cents, note]) => <tr key={name}><td>{name.trim()}</td><td className="r money">{formatCents(cents)}</td><td>{note ?? "—"}</td></tr>)}</tbody></table></div></div><div className="card card-pad"><h2 className="section-title">Baixas contábeis</h2><div className="section-sub">Parcelas vencidas há 90 dias ou mais.</div>{writeOffError ? <p className="muted">Não foi possível carregar as baixas como perda.</p> : writeOff ? <div className="kv"><div><span>Baixado como perda</span><b>{formatCents(Number(writeOff.written_off_cents))}</b></div><div><span>Perdas em aberto</span><b>{formatCents(Number(writeOff.open_cents))}</b></div><div><span>Recuperado no mês</span><b>{formatCents(Number(writeOff.recovered_cents))}</b></div></div> : <p className="muted">Sem baixas de perda neste mês.</p>}</div></div>
      <div className="card"><div className="card-pad"><h2 className="section-title">Resultado por loja</h2><div className="section-sub">Recebimentos líquidos, antecipações, comissões e mensalidades.</div></div>{byStoreError ? <p className="card-pad muted">Não foi possível carregar o resultado por loja.</p> : stores.length === 0 ? <p className="card-pad muted">Nenhuma loja teve movimento neste mês.</p> : <div className="table-wrap"><table className="tbl"><thead><tr><th>Loja</th><th className="r">Recebido líquido</th><th className="r">Antecipaçōes</th><th className="r">Comissão</th><th className="r">Mensalidades</th><th className="r">Resultado</th></tr></thead><tbody>{stores.map((row) => <tr key={row.store_id}><td><Link href={`/operador/lojas/${row.store_id}`}>{row.name}</Link></td><td className="r money">{formatCents(Number(row.received_cents))}</td><td className="r money">{formatCents(Number(row.payouts_cents))}</td><td className="r money">{formatCents(Number(row.commission_cents))}</td><td className="r money">{formatCents(Number(row.fees_cents))}</td><td className="r money">{formatCents(Number(row.result_cents))}</td></tr>)}</tbody></table></div>}</div>
      {!forecastError && cash.length > 0 && <div className="card"><div className="card-pad"><h2 className="section-title">Previsão de caixa · próximos 12 meses</h2></div><div className="table-wrap"><table className="tbl"><thead><tr><th>Mês</th><th className="r">Parcelas previstas</th><th className="r">Acordos previstos</th><th className="r">Total previsto</th></tr></thead><tbody>{cash.map((row) => <tr key={row.month}><td>{row.month}</td><td className="r money">{formatCents(Number(row.installments_cents))}</td><td className="r money">{formatCents(Number(row.agreements_cents))}</td><td className="r money">{formatCents(Number(row.installments_cents) + Number(row.agreements_cents))}</td></tr>)}</tbody></table></div></div>}
    </>}
    {operatorCan(membership.operator_role, "admin") && <div className="card card-pad"><h2 className="section-title">Meta mensal</h2><form action={setOperationGoal} className="toolbar"><label className="field">Meta de vendas (R$)<input className="input" name="goal" inputMode="decimal" defaultValue={goalRow?.operation_goal_cents ? (Number(goalRow.operation_goal_cents) / 100).toFixed(2).replace(".", ",") : ""} /></label><button className="btn btn-primary" type="submit">Salvar meta</button></form></div>}
    <div className="toolbar"><Link className="btn" href={`/operador/custos?mes=${month}`}>Custos operacionais</Link><Link className="btn" href={`/operador/tesouraria?mes=${month}`}>Tesouraria</Link><Link className="btn" href="/operador/movimentacoes">Movimentaçōes</Link></div>
  </>;
}
