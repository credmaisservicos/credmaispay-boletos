import Link from "next/link";
import { ModalAction } from "@/components/modal-action";
import { FieldMonthComparison } from "@/components/field-month-comparison";
import { FieldGoalForm } from "../field-forms";
import { loadFieldGoalResults } from "@/lib/field-goal-results-data";
import { goalProgress } from "@/lib/field-goal-results.mjs";
import { FieldModuleFeedback } from "../oportunidades/customer-field-modules-ui";
import { FieldEarningsNav } from "../field-nav";

function Progress({ label, actual, target }: { label: string; actual: number; target: number }) {
  const progress = goalProgress(actual, target);
  return <div className="rua-meter"><div className="rua-meter-top"><span>{label}</span><strong>{actual} / {target > 0 ? target : "sem meta"}</strong></div>
    {progress.percent !== null && <div className="ob-track" role="img" aria-label={`${label}: ${progress.percent}% da meta`}><i className="om-grow" style={{ width: `${Math.min(100, progress.percent)}%` }} /></div>}
    {progress.percent !== null && <small>{progress.remaining > 0 ? "Faltam " + progress.remaining : progress.excess > 0 ? "Meta superada em " + progress.excess : "Meta atingida"}</small>}
  </div>;
}

export default async function Goals({ searchParams }: { searchParams: Promise<{ mes?: string; erro?: string; salvo?: string }> }) {
  const params = await searchParams;
  const { results, month, previousResults, previousMonth } = await loadFieldGoalResults(params.mes);
  if (!results) return <div className="ob-page"><h1>Metas e resultados</h1><FieldEarningsNav month={month} current="metas" /><section className="capp-card"><p role="alert">Não foi possível carregar as metas. Tente novamente.</p></section></div>;
  const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  return <div className="ob-page">
    <div className="ob-hello om-rise"><div><h1>Metas e resultados</h1></div><div className="ob-acts"><a className="ob-btn" href={`/rua/exportar-modulos?modulo=metas&mes=${month}`}>Exportar CSV</a></div></div>
    <FieldEarningsNav month={month} current="metas" />
    <FieldModuleFeedback error={params.erro} saved={params.salvo} />
    <form className="capp-form capp-period-filter" method="get"><label htmlFor="goals-month">Mês de referência</label><div className="capp-pay-actions"><input type="month" id="goals-month" name="mes" required min="2020-01" max="2099-12" defaultValue={month} /><button className="capp-button is-secondary">Ver mês</button></div></form>
    {results.items.length === 0 ? <section className="ob-card"><div className="rua-empty"><strong>Nenhum vendedor ativo disponível</strong>As metas aparecem aqui quando a equipe tiver vendedores ativos.<Link href="/rua" className="ob-btn">Voltar ao início</Link></div></section> : <div className="rua-goals">{results.items.map(goal => <section className="ob-card rua-goal-card" key={goal.seller_id} aria-labelledby={`meta-${goal.seller_id}`}>
      <header><h2 id={`meta-${goal.seller_id}`}>{goal.name}</h2>{goal.overdue > 0 && <Link href={`/rua/agenda?retorno=overdue&responsavel=${goal.seller_id}#agenda-overdue`} className="rua-pill is-bad">{goal.overdue} {goal.overdue === 1 ? "retorno vencido" : "retornos vencidos"}</Link>}</header>
      <Progress label="Visitas" actual={goal.actual_visits} target={goal.visits} />
      <Progress label="Oportunidades" actual={goal.actual_opportunities} target={goal.opportunities} />
      <Progress label="Oportunidades com venda real" actual={goal.actual_conversions} target={goal.conversions} />
      <h3>Atividade real vinculada às fichas</h3>
      <dl className="rua-facts"><div><dt>Propostas criadas</dt><dd>{goal.proposals}</dd></div><div><dt>Vendas efetivadas</dt><dd>{goal.sales}</dd></div><div><dt>Valor vendido</dt><dd>{money.format(goal.sales_cents / 100)}</dd></div></dl>
      {results.me.kind === "coordinator" && goal.seller_id !== results.me.id && results.members.some(member => member.id === goal.seller_id) && <ModalAction label="Definir metas deste mês" title="Definir metas deste mês" triggerClassName="ob-btn">
        <FieldGoalForm goal={goal} month={month} /></ModalAction>}
    </section>)}</div>}
    <FieldMonthComparison current={results} previous={previousResults} month={month} previousMonth={previousMonth}/>
    <details className="ob-card ob-fold"><summary className="disclosure-button">Como os números são contados</summary>
      <div className="ob-fold-content">
        <p className="capp-muted">Período mensal no horário de Brasília. Visitas são contatos registrados pelo vendedor; oportunidades seguem o responsável atual na equipe de origem. A meta de conversões mede oportunidades com ao menos uma venda real vinculada no mês. Alterar a situação do contato não gera conversão.</p>
        <p className="capp-muted">Propostas contam solicitações reais vinculadas às fichas, sem rascunhos, pela data de criação da proposta. Vendas efetivadas contam vendas vinculadas não canceladas, pela data da venda. São atividades mensais independentes: uma venda pode vir de proposta de outro mês, e uma ficha pode gerar mais de uma venda. O valor vendido é o valor da venda, sem somar juros, dívida ou recebimentos. Propostas não têm meta própria. Retornos vencidos mostram a posição de hoje.</p>
      </div>
    </details>
  </div>;
}
