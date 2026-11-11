import { ModuleExportLink } from "@/components/module-export-link";
import { commercialParams,commercialRange, commercialSearch, commercialUuid } from "@/lib/commercial-reporting";
import { CommercialFilters, CommercialPagination } from "@/components/commercial-reporting-filters";
import Link from "next/link";
import { requireOperatorPermission } from "@/lib/operator/context";
import { type Closing } from "@/lib/operator/closing";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { EXPENSE_CATEGORIES, EXPENSE_STATUSES, operatorCostTotals, operatorMonthRange, type OperatorExpense } from "@/lib/operator-modules";
import { ErrorNote } from "@/components/ui";
import { DonutChart } from "@/components/charts";
import { ExpenseForm } from "./expense-form";

export default async function CostsPage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  const { client, user } = await requireOperatorPermission("finance");
  const params = commercialParams(await searchParams);
  const month = operatorMonthRange(params.mes ?? "") ? params.mes! : todayInBrazil().slice(0, 7);
  const range = commercialRange(params.pagina);
  let query=client.from("operator_expenses").select("id,competence,category,description,amount_cents,status",{count:"exact"}).eq("competence",`${month}-01`).order("created_at",{ascending:false}).order("id",{ascending:false});
  if(params.q)query=query.ilike("description",`%${commercialSearch(params.q)}%`);
  if(params.filtro&&params.filtro in EXPENSE_STATUSES)query=query.eq("status",params.filtro);
  if(params.categoria&&params.categoria in EXPENSE_CATEGORIES)query=query.eq("category",params.categoria);
  const [{ data, error, count }, closingResult, summaryResult, selectedResult] = await Promise.all([
    query.range(range.from,range.to),
    client.rpc("monthly_closing", { p_month: `${month}-01` }),
    client.rpc("operator_treasury_summary", { p_month: `${month}-01` }),
    commercialUuid(params.editar)?client.from("operator_expenses").select("id,competence,category,description,amount_cents,status").eq("id",params.editar!).maybeSingle():Promise.resolve({data:null,error:null}),
  ]);
  const expenses = (data ?? []) as OperatorExpense[];
  // Whole month by category for the donut (the list above is paged and filtered).
  const { data: monthRows } = await client.from("operator_expenses").select("category, amount_cents, status").eq("competence", `${month}-01`).limit(5000);
  const byCategory = Object.entries(EXPENSE_CATEGORIES).map(([key, label], index) => { const cents = ((monthRows ?? []) as { category: string; amount_cents: number }[]).filter((row) => row.category === key).reduce((sum, row) => sum + Number(row.amount_cents), 0); return { label: String(label), value: cents, display: formatCents(cents), color: ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--muted)"][index % 6] }; });
  const selected=selectedResult.data as OperatorExpense|null;
  const closing = closingResult.data as Closing | null;
  const summary = summaryResult.data as { expenses_paid_cents: number; expenses_planned_cents: number; fees_cents: number } | null;
  let totals: ReturnType<typeof operatorCostTotals> | null = null;
  if (!closingResult.error && !summaryResult.error && closing && summary) {
    try {
      const gross = Number(closing.installments_cents) + Number(closing.entries_cents) + Number(closing.agreements_cents) - Number(closing.payouts_generated_cents) + Number(closing.fees_cents);
      totals = operatorCostTotals(gross, Number(summary.fees_cents), [{ amount_cents: Number(summary.expenses_paid_cents), status: "paid" }, { amount_cents: Number(summary.expenses_planned_cents), status: "planned" }]);
    } catch { totals = null; }
  }
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança e financeiro</p><h1>Custos operacionais</h1><p>Despesas da CredMaisPay por competência e resultado após custos registrados.</p></div><Link href="/operador/tesouraria" className="button-secondary">Ver tesouraria</Link></div>
    <form method="get" className="inline-actions mb-3"><label>Competência <input type="month" name="mes" defaultValue={month} required className="month-input" /></label><button className="button-secondary">Ver mês</button></form>
    {params.salvo && <div className="info-banner" role="status">Despesa salva.</div>}
    {params.erro && <ErrorNote>{params.erro === "preview" ? "Pré-visualização: registros não são gravados." : params.erro === "dados" ? "Confira competência, descrição e valor positivo com até duas casas decimais." : "Não foi possível salvar. Confira sua permissão e tente novamente."}</ErrorNote>}
    <div className="closing-band">
      <section className="panel"><DonutChart title="Despesas por categoria" caption={month} center={formatCents(byCategory.reduce((sum, item) => sum + item.value, 0))} centerLabel="no mês" slices={byCategory} /></section>
      <section className="panel cost-meter"><h2 className="closing-title">Resultado depois dos custos</h2>{totals ? <>
        <strong className={totals.result < 0 ? "is-negative" : undefined}>{formatCents(totals.result)}</strong>
        <span className="advance-split" role="img" aria-label="Quanto do resultado bruto os custos consomem"><i style={{ width: `${(totals.result + totals.paid + totals.fees) > 0 ? Math.max(0, Math.min(100, totals.result / (totals.result + totals.paid + totals.fees) * 100)) : 0}%` }} /><b style={{ width: `${(totals.result + totals.paid + totals.fees) > 0 ? Math.min(100, (totals.paid + totals.fees) / (totals.result + totals.paid + totals.fees) * 100) : 0}%` }} /></span>
        <p className="form-microcopy">Verde: o que sobra. Âmbar: despesas pagas e tarifas sobre o resultado bruto de {formatCents((totals.result + totals.paid + totals.fees))}.</p></> : <p className="form-microcopy">Resultado indisponível neste mês.</p>}</section>
    </div>
    {!totals ? <ErrorNote>Não foi possível calcular o resultado deste mês.</ErrorNote> : <section className="panel mb-3"><div className="panel-header"><div><h2>Resultado de {month}</h2><p>Base do fechamento: recebimentos − antecipações geradas + mensalidades recebidas.</p></div></div><table className="closing-table"><tbody>
      <tr><th>Despesas pagas da competência</th><td>{formatCents(totals.paid)}</td></tr><tr><th>Despesas previstas da competência</th><td>{formatCents(totals.planned)}</td></tr><tr><th>Tarifas Asaas registradas no mês (produção)</th><td>{formatCents(totals.fees)}</td></tr><tr className="is-total"><th>Resultado após despesas pagas e tarifas registradas</th><td>{formatCents(totals.result)}</td></tr>
    </tbody></table><p className="px-4 pb-4 form-microcopy">Resultado operacional parcial, não saldo bancário. Não desconta despesas previstas, impostos sem registro nem tarifas ainda não registradas. Competência das despesas e data dos recebimentos podem divergir. Tarifas Asaas incluem recebimentos e transferências concluídas (pela data do primeiro registro), subtraídas uma vez.</p></section>}
    <section className="panel mb-3"><div className="panel-header"><h2>Nova despesa</h2></div><div className="p-4"><ExpenseForm key={`${user.id}:new:${month}`} returnParams={params} month={month} /></div></section>
    {params.editar&&(!selected||selectedResult.error)&&<ErrorNote>Despesa indisponível para edição.</ErrorNote>}
    {selected&&<section className="panel mb-3"><div className="panel-header"><h2>Despesa selecionada</h2></div><div className="p-4"><ExpenseForm key={`${user.id}:${selected.id}`} returnParams={params} month={selected.competence.slice(0,7)} expense={selected}/></div></section>}
    <ModuleExportLink area="operador" module="custos" params={params} /><section className="panel"><CommercialFilters params={params} dates={false} extraKeys={["categoria"]} stages={EXPENSE_STATUSES} extra={<label className="form-field">Categoria<select name="categoria" defaultValue={params.categoria??""}><option value="">Todas</option>{Object.entries(EXPENSE_CATEGORIES).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}/><div className="panel-header"><h2>Despesas do mês</h2></div>{error ? <ErrorNote>Não foi possível carregar as despesas.</ErrorNote> : expenses.length === 0 ? <p className="p-4">Nenhuma despesa registrada nesta competência.</p> : <div className="p-4 space-y-3">{expenses.map(expense => <details key={expense.id} className="detail-card"><summary>{expense.description} · {formatCents(Number(expense.amount_cents))} · {EXPENSE_STATUSES[expense.status]}</summary><p className="form-microcopy">{EXPENSE_CATEGORIES[expense.category]}</p><ExpenseForm key={`${user.id}:${expense.id}`} returnParams={params} month={month} expense={expense} /></details>)}</div>}<CommercialPagination path="/operador/custos" params={params} page={range.page} count={count??0}/></section>
  </div>;
}
