import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CountUp } from "@/components/operator/count-up";
import { requireOperatorPermission } from "@/lib/operator/context";
import { shiftMonth } from "@/lib/operator/finance-view";
import { readOperatorBalance } from "@/lib/operator-modules-balance";
import { operatorMonthRange } from "@/lib/operator-modules";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { ErrorNote } from "@/components/ui";
import "./tesouraria.css";

type Treasury = { received_cents: number; net_cents: number; receipt_fees_cents: number; transfer_fees_cents: number; fees_cents: number; committed_payouts_cents: number; pending_operations: number; pending_transfers: number; charges_cents: number; expenses_planned_cents: number };
type StoreResult = { store_id: string; name: string; received_cents: number; payouts_cents: number; result_cents: number };

/** Treasury as a money panel: the Asaas balance now, the projected inflow drawn as a line, what came in this month and what is already committed. Read only. */
export default async function TreasuryPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { client } = await requireOperatorPermission("finance");
  const params = await searchParams;
  const current = todayInBrazil().slice(0, 7);
  const month = operatorMonthRange(params.mes ?? "") ? params.mes! : current;
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const [{ data, error }, balance, { data: forecast, error: forecastError }, { data: byStore }] = await Promise.all([
    client.rpc("operator_treasury_summary", { p_month: `${month}-01` }), readOperatorBalance(),
    client.rpc("operator_cash_forecast"), client.rpc("monthly_closing_by_store", { p_month: `${month}-01` }),
  ]);
  const summary = data as Treasury | null;
  const committed = summary ? Number(summary.committed_payouts_cents) + Number(summary.expenses_planned_cents) : 0;
  const after = balance.status === "available" && summary ? balance.cents - committed : null;
  // Projected inflow per month (installments and agreements due), drawn as a line.
  const months = ((forecastError ? [] : forecast ?? []) as { month: string; installments_cents: number; agreements_cents: number }[]).map((row) => ({ key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month}T12:00:00Z`)).replace(".", ""), cents: Number(row.installments_cents) + Number(row.agreements_cents) }));
  const top = Math.max(1, ...months.map((point) => point.cents));
  const point = (index: number, cents: number) => `${months.length > 1 ? 14 + index / (months.length - 1) * 572 : 300},${Math.round(150 - cents / top * 120)}`;
  const line = months.map((entry, index) => `${index ? "L" : "M"}${point(index, entry.cents)}`).join(" ");
  const stores = ((byStore ?? []) as StoreResult[]).sort((a, b) => Number(b.received_cents) - Number(a.received_cents)).slice(0, 8);
  const storeMax = Math.max(1, ...stores.map((row) => Number(row.received_cents)));

  return <div className="page-content ob-page ts-page">
    <header className="ob-hello">
      <div><p>O saldo no provedor, o que entrou no mês e o que já está comprometido. Esta página só consulta: não transfere nem paga contas.</p><h1>Tesouraria</h1></div>
      <div className="ob-acts">
        <Link className="ob-arrow" href={`/operador/tesouraria?mes=${shiftMonth(month, -1)}`} aria-label="Mês anterior"><ChevronLeft size={16} aria-hidden="true" /></Link>
        <form method="get" className="ts-month"><label className="screen-reader-only" htmlFor="treasury-month">Mês</label><input id="treasury-month" type="month" name="mes" defaultValue={month} required className="month-input" /><button className="ob-chip" type="submit">Ver mês</button></form>
        <Link className="ob-arrow" href={`/operador/tesouraria?mes=${shiftMonth(month, 1)}`} aria-label="Próximo mês"><ChevronRight size={16} aria-hidden="true" /></Link>
        <Link href="/operador/custos" className="ob-btn is-dark">Ver custos</Link>
      </div>
    </header>

    <div className="ts-top">
      <section className="ob-card ob-dark" aria-label="Saldo no Asaas">
        <div className="ob-head"><div><h2>Disponível no Asaas agora</h2><p>{balance.status === "available" ? (balance.environment === "sandbox" ? "Ambiente de testes: saldo sem valor financeiro real." : "Consultado agora no provedor.") : balance.status === "unconfigured" ? "Asaas não configurado ou desativado." : "Saldo indisponível: a consulta falhou. Atualize a página."}</p></div></div>
        <strong className="ob-big">{balance.status === "available" ? <CountUp value={balance.cents} format="brl" /> : "—"}</strong>
        <dl className="ts-facts"><div><dt>Comprometido</dt><dd>{summary ? formatCents(committed) : "—"}</dd></div><div className={after !== null && after < 0 ? "is-hot" : undefined}><dt>Depois dos compromissos</dt><dd>{after !== null ? formatCents(after) : "—"}</dd></div></dl>
      </section>
      <section className="ob-card" aria-labelledby="ts-line-title">
        <div className="ob-head"><div><h2 id="ts-line-title">Entradas previstas por mês</h2><p>Parcelas e acordos com vencimento, se os clientes pagarem em dia</p></div></div>
        {months.length > 0 ? <>
          <svg className="ts-line" viewBox="0 0 600 170" role="img" aria-label={`Entradas previstas: ${months.map((entry) => `${entry.label} ${formatCents(entry.cents)}`).join(", ")}`}>
            <path d={`${line} L${point(months.length - 1, 0).split(",")[0]},150 L${point(0, 0).split(",")[0]},150 Z`} className="ts-area" />
            <path d={line} pathLength={1000} className="ts-stroke om-draw" />
            {months.map((entry, index) => <circle key={entry.key} cx={point(index, entry.cents).split(",")[0]} cy={point(index, entry.cents).split(",")[1]} r={index === 0 ? 5 : 3} className={index === 0 ? "ts-now" : "ts-dot"} />)}
          </svg>
          <ol className="ts-axis">{months.map((entry) => <li key={entry.key}><b>{entry.label}</b><span>{formatCents(entry.cents)}</span></li>)}</ol>
        </> : <p className="ob-ghost">{forecastError ? "Não foi possível calcular a projeção agora." : "Sem parcelas a vencer nos próximos meses. Quando houver vendas, a projeção aparece aqui."}</p>}
      </section>
    </div>

    {error || !summary ? <ErrorNote>Não foi possível consultar os registros internos.</ErrorNote> : <>
      <div className="ts-mid">
        <section className="ob-card" aria-labelledby="ts-in-title"><div className="ob-head"><div><h2 id="ts-in-title">Recebimentos de {monthLabel}</h2><p>{formatCents(Number(summary.received_cents))} brutos registrados em produção</p></div></div>
          <ul className="ob-bars">
            <li><div><span>Líquido para a CredMaisPay</span><span className="ob-track"><i className="om-grow" style={{ width: `${Number(summary.received_cents) > 0 ? Number(summary.net_cents) / Number(summary.received_cents) * 100 : 0}%` }} /></span><b>{formatCents(Number(summary.net_cents))}</b></div></li>
            <li><div><span>Tarifas dos recebimentos</span><span className="ob-track"><i className="om-grow" style={{ width: `${Number(summary.received_cents) > 0 ? Number(summary.receipt_fees_cents) / Number(summary.received_cents) * 100 : 0}%` }} /></span><b>{formatCents(Number(summary.receipt_fees_cents))}</b></div></li>
          </ul>
          <p className="ob-quiet">Tarifas de transferências do mês: {formatCents(Number(summary.transfer_fees_cents))} · total de tarifas: {formatCents(Number(summary.fees_cents))}.</p>
        </section>
        <section className="ob-card"><div className="ob-head"><div><h2>Situação do provedor</h2><p>Cobranças ou envios que o banco ainda não confirmou</p></div></div>
          <ul className="ob-list">
            <li><div className={Number(summary.pending_operations) ? "ts-warn" : undefined}><span className="ob-txt"><strong>Operações incertas</strong><small>Confira na Conciliação</small></span><b>{Number(summary.pending_operations)}</b></div></li>
            <li><div className={Number(summary.pending_transfers) ? "ts-warn" : undefined}><span className="ob-txt"><strong>Transferências em acompanhamento</strong><small>Antecipações enviando pelo banco</small></span><b>{Number(summary.pending_transfers)}</b></div></li>
          </ul>
        </section>
      </div>
      <section aria-labelledby="commitments">
        <h2 id="commitments" className="ts-title">Compromissos e projeções</h2>
        <ul className="ts-commit">
          <li><Link className="ob-card" href="/operador/repasses"><small>Antecipações a enviar</small><strong className="ob-big">{formatCents(Number(summary.committed_payouts_cents))}</strong><span>A aprovar, na fila, enviando ou com falha</span></Link></li>
          <li><Link className="ob-card" href={`/operador/custos?mes=${month}`}><small>Despesas previstas de {monthLabel}</small><strong className="ob-big">{formatCents(Number(summary.expenses_planned_cents))}</strong><span>Lançadas em Custos como previstas</span></Link></li>
          <li><Link className="ob-card" href="/operador/cobrancas"><small>Cobranças a receber</small><strong className="ob-big">{formatCents(Number(summary.charges_cents))}</strong><span>Criadas no Asaas sem recebimento registrado</span></Link></li>
        </ul>
        <p className="ob-quiet">Cobranças são projeção e podem exigir conciliação. Tarifas e despesas são da CredMaisPay e não reduzem a antecipação da loja.</p>
      </section></>}

    <section className="ob-card">
      <div className="ob-head"><div><h2>Recebido por loja em {monthLabel}</h2><p>As lojas que mais movimentaram dinheiro no mês</p></div><Link className="ob-chip" href={`/operador/fechamento?mes=${month}`}>Abrir fechamento</Link></div>
      {stores.length === 0 ? <p className="ob-ghost">Nenhuma loja com recebimento neste mês.</p> : <ul className="ob-bars">{stores.map((row) => <li key={row.store_id}><Link href={`/operador/lojas/${row.store_id}`}><span>{row.name}</span><span className="ob-track"><i className="om-grow" style={{ width: `${Number(row.received_cents) / storeMax * 100}%` }} /></span><b>{formatCents(Number(row.received_cents))}</b></Link></li>)}</ul>}
    </section>
  </div>;
}
