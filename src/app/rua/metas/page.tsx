import { FieldMonthComparison } from "@/components/field-month-comparison";
import { PendingSubmit } from "@/components/pending-submit";
import { saveFieldGoal } from "@/app/actions/customer-field-modules";
import { loadFieldGoalResults } from "@/lib/field-goal-results-data";
import { goalProgress } from "@/lib/field-goal-results.mjs";
import { FieldModuleNav, FieldModuleFeedback } from "../oportunidades/customer-field-modules-ui";

function Progress({ label, actual, target }: { label: string; actual: number; target: number }) {
  const progress = goalProgress(actual, target);
  return <div><p>{label}: <strong>{actual} / {target > 0 ? target : "sem meta"}</strong></p>
    <p className="capp-muted">{progress.percent === null ? "Sem meta definida." : `${progress.percent}% da meta · Faltam ${progress.remaining}.`}{progress.excess > 0 && target > 0 ? ` Excedente: ${progress.excess}.` : ""}</p>
  </div>;
}

export default async function Goals({ searchParams }: { searchParams: Promise<{ mes?: string; erro?: string; salvo?: string }> }) {
  const params = await searchParams;
  const { results, month, previousResults, previousMonth } = await loadFieldGoalResults(params.mes);
  if (!results) return <section className="capp-card"><p role="alert">Não foi possível carregar as metas. Tente novamente.</p></section>;
  return <>
    <h1 className="capp-title">Metas e resultados</h1><FieldModuleNav />
    <FieldModuleFeedback error={params.erro} saved={params.salvo} />
    <form className="capp-card capp-form" method="get"><label htmlFor="goals-month">Mês de referência</label><input type="month" id="goals-month" name="mes" required min="2020-01" max="2099-12" defaultValue={month} /><button className="capp-button is-secondary">Consultar mês</button></form>
    <p><a className="capp-button is-secondary" href={`/rua/exportar-modulos?modulo=metas&mes=${month}`}>Exportar CSV deste mês</a></p>
    <p className="capp-muted">Período mensal no horário de Brasília. Visitas são contatos registrados pelo vendedor; oportunidades seguem o responsável atual na equipe de origem. A meta de conversões mede oportunidades com ao menos uma venda real vinculada no mês. Alterar a situação do contato não gera conversão.</p>
    <p className="capp-muted">Propostas contam solicitações reais vinculadas às fichas, sem rascunhos, pela data de criação da proposta. Vendas efetivadas contam vendas vinculadas não canceladas, pela data da venda. São atividades mensais independentes: uma venda pode vir de proposta de outro mês, e uma ficha pode gerar mais de uma venda. O valor vendido é o valor da venda, sem somar juros, dívida ou recebimentos. Propostas não têm meta própria. Retornos vencidos mostram a posição de hoje.</p>
    <FieldMonthComparison current={results} previous={previousResults} month={month} previousMonth={previousMonth}/>
    {results.items.length === 0 ? <p className="capp-empty">Nenhum vendedor ativo disponível.</p> : results.items.map(goal => <section className="capp-card" key={goal.seller_id}>
      <h2>{goal.name}</h2>
      <Progress label="Visitas" actual={goal.actual_visits} target={goal.visits} />
      <Progress label="Oportunidades" actual={goal.actual_opportunities} target={goal.opportunities} />
      <Progress label="Oportunidades com venda real" actual={goal.actual_conversions} target={goal.conversions} />
      <h3>Atividade real vinculada às fichas</h3>
      <p>Propostas criadas: <strong>{goal.proposals}</strong> <span className="capp-muted">· sem meta própria</span></p>
      <p>Vendas efetivadas: <strong>{goal.sales}</strong></p>
      <p>Valor vendido: <strong>{new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(goal.sales_cents / 100)}</strong></p>
      <p className={goal.overdue > 0 ? "capp-pill is-bad" : "capp-muted"}>{goal.overdue} retorno(s) vencido(s)</p>
      {results.me.kind === "coordinator" && goal.seller_id !== results.me.id && results.members.some(member => member.id === goal.seller_id) && <details><summary className="disclosure-button">Definir metas deste mês</summary>
        <form action={saveFieldGoal} className="capp-form"><input type="hidden" name="seller_id" value={goal.seller_id} /><input type="hidden" name="month" value={month} />
          {([["visits", "Visitas", goal.visits], ["opportunities", "Oportunidades", goal.opportunities], ["conversions", "Oportunidades com venda real", goal.conversions]] as const).map(([key, label, value]) => <div key={key}><label htmlFor={`${goal.seller_id}-${key}`}>{label}</label><input name={key} id={`${goal.seller_id}-${key}`} type="number" min="0" max="100000" required defaultValue={value} /></div>)}
          <PendingSubmit className="capp-button">Salvar metas</PendingSubmit>
        </form></details>}
    </section>)}
  </>;
}
