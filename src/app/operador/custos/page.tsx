import { ModuleExportLink } from "@/components/module-export-link";
import { commercialParams,commercialRange, commercialSearch, commercialUuid } from "@/lib/commercial-reporting";
import { CommercialFilters, CommercialPagination } from "@/components/commercial-reporting-filters";
import Link from "next/link";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { ModalAction } from "@/components/modal-action";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireOperatorPermission } from "@/lib/operator/context";
import { type Closing } from "@/lib/operator/closing";
import { closingResultCents, shiftMonth } from "@/lib/operator/finance-view";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { EXPENSE_CATEGORIES, EXPENSE_STATUSES, operatorCostTotals, operatorMonthRange, type OperatorExpense } from "@/lib/operator-modules";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { ExpenseForm, MarkPaidForm } from "./expense-form";
import "./custos.css";

/** Operating costs: category menu on the left, new expense form with the effect on the result, and the month's expenses below. */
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
  const selected=selectedResult.data as OperatorExpense|null;
  const closing = closingResult.data as Closing | null;
  const summary = summaryResult.data as { expenses_paid_cents: number; expenses_planned_cents: number; fees_cents: number } | null;
  const summaryAmounts = summaryResult.error ? null : summary;
  let totals: ReturnType<typeof operatorCostTotals> | null = null;
  if (!closingResult.error && !summaryResult.error && closing && summary) {
    try {
      totals = operatorCostTotals(closingResultCents(closing), Number(summary.fees_cents), [{ amount_cents: Number(summary.expenses_paid_cents), status: "paid" }, { amount_cents: Number(summary.expenses_planned_cents), status: "planned" }]);
    } catch { totals = null; }
  }
  const gross = totals ? totals.result + totals.paid + totals.fees : 0;
  const cutPercent = gross > 0 && totals ? Math.max(0, Math.min(100, (totals.paid + totals.fees) / gross * 100)) : 0;
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const hrefFor = (extra: Record<string, string>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ mes: month, categoria: params.categoria ?? "", filtro: params.filtro ?? "", q: params.q ?? "", ...extra })) if (value) search.set(key, value);
    return `/operador/custos?${search}`;
  };
  const category = params.categoria && params.categoria in EXPENSE_CATEGORIES ? params.categoria : "";

  return <div className="page-content ob-page cu-page">
    <FinanceHeading title="Custos operacionais" description="Registre despesas e confira o que já foi pago por competência." backHref="/operador/financeiro">
      <ModalAction label="Registrar despesa" title="Registrar despesa" subtitle={monthLabel} triggerClassName="ob-btn is-dark"><ExpenseForm key={`${user.id}:new:${month}`} returnParams={params} month={month} /></ModalAction>
    </FinanceHeading>
    {params.salvo && <div className="info-banner" role="status">Despesa salva.</div>}
    {params.erro && <ErrorNote>{params.erro === "preview" ? "Pré-visualização: registros não são gravados." : params.erro === "dados" ? "Confira competência, descrição e valor positivo com até duas casas decimais." : "Não foi possível salvar. Confira sua permissão e tente novamente."}</ErrorNote>}

    <div className="cu-layout">
      <section className="ob-card cu-menu" aria-labelledby="cu-period"><h2 id="cu-period">Competência · {monthLabel}</h2>
        <nav className="cu-months" aria-label="Competência">
          <Link className="ob-arrow" href={hrefFor({ mes: shiftMonth(month, -1), pagina: "" })} aria-label="Mês anterior"><ChevronLeft size={16} aria-hidden="true" /></Link>
          <form method="get"><label className="screen-reader-only" htmlFor="cu-month">Competência</label><input id="cu-month" type="month" name="mes" defaultValue={month} required className="month-input" /><button className="ob-chip" type="submit">Ver mês</button></form>
          <Link className="ob-arrow" href={hrefFor({ mes: shiftMonth(month, 1), pagina: "" })} aria-label="Próximo mês"><ChevronRight size={16} aria-hidden="true" /></Link>
        </nav>
      </section>
      <FinanceSummary label={monthLabel} metrics={[
        { label: "Despesas previstas", value: summaryAmounts ? formatCents(Number(summaryAmounts.expenses_planned_cents)) : "Indisponível", detail: "Todas as categorias", href: hrefFor({ categoria: "", q: "", filtro: "planned" }) },
        { label: "Despesas pagas", value: summaryAmounts ? formatCents(Number(summaryAmounts.expenses_paid_cents)) : "Indisponível", detail: "Todas as categorias", href: hrefFor({ categoria: "", q: "", filtro: "paid" }) },
        { label: "Tarifas Asaas", value: summaryAmounts ? formatCents(Number(summaryAmounts.fees_cents)) : "Indisponível", detail: "Operações de produção" },
      ]} />

      <div className="cu-main">
        {params.editar&&(!selected||selectedResult.error)&&<ErrorNote>Despesa indisponível para edição.</ErrorNote>}
        {selected&&<section className="ob-card" aria-labelledby="cu-selected"><div className="ob-head"><div><h2 id="cu-selected">Despesa selecionada</h2></div></div><ExpenseForm key={`${user.id}:${selected.id}`} returnParams={params} month={selected.competence.slice(0,7)} expense={selected}/></section>}

        <section className="ob-card" aria-labelledby="cu-list">
          <div className="ob-head"><div><h2 id="cu-list">Despesas do mês</h2><p>{category ? EXPENSE_CATEGORIES[category as keyof typeof EXPENSE_CATEGORIES] : "Todas as categorias"} · mais recentes primeiro</p></div><span className="ob-chip is-on">{error ? "—" : count ?? 0}</span></div>
          <CommercialFilters params={{ ...params, mes: month }} dates={false} stages={EXPENSE_STATUSES} extraKeys={["categoria"]} extra={<label className="form-field">Categoria<select name="categoria" defaultValue={category}><option value="">Todas</option>{Object.entries(EXPENSE_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>} />
          {!error && <ModuleExportLink area="operador" module="custos" params={{ ...params, mes: month }} />}
          {error ? <ErrorNote retry>Não foi possível carregar as despesas.</ErrorNote> : expenses.length === 0 ? <div className="cu-empty"><strong>Nenhuma despesa neste recorte</strong><span>Altere os filtros ou use Registrar despesa para fazer um lançamento.</span></div> : <ul className="cu-list">{expenses.map(expense => <li key={expense.id} className={`cu-item is-${expense.status}`}>
            <div className="cu-item-main"><strong>{expense.description}</strong><small>{EXPENSE_CATEGORIES[expense.category]}</small></div>
            <span className="cu-status">{EXPENSE_STATUSES[expense.status]}</span>
            <b className="cu-amount">{formatCents(Number(expense.amount_cents))}</b>
            <div className="cu-acts">{expense.status === "planned" && <ModalAction label="Registrar pagamento" title="Registrar pagamento de despesa" subtitle={`${expense.description} · ${formatCents(Number(expense.amount_cents))}`} triggerClassName="ob-btn"><MarkPaidForm expense={expense} returnParams={params} /></ModalAction>}</div>
            <details className="cu-edit"><summary className="disclosure-button">Editar</summary><ExpenseForm key={`${user.id}:${expense.id}`} returnParams={params} month={month} expense={expense} /></details>
          </li>)}</ul>}
          <CommercialPagination path="/operador/custos" params={params} page={range.page} count={count??0}/>
        </section>
        <div className="cu-form-row">
          <details className="ob-card cu-effect"><summary className="disclosure-button">Efeito no resultado</summary>
            <p className="ob-quiet">Base do fechamento: recebimentos − antecipações geradas + mensalidades recebidas.</p>
            {totals ? <>
              <strong className={`ob-big${totals.result < 0 ? " cu-negative" : ""}`}><CountUp value={totals.result} format="brl" /></strong>
              <span className="cu-cut" role="img" aria-label={`Despesas pagas e tarifas consomem ${Math.round(cutPercent)}% do resultado bruto de ${formatCents(gross)}`}><i className="om-grow" style={{ width: `${cutPercent}%` }} /></span>
              <p className="ob-label">Resultado depois das despesas pagas e tarifas. Elas consomem {Math.round(cutPercent)}% do bruto de {formatCents(gross)}.</p>
              <dl className="cu-sums"><div><dt>Despesas pagas</dt><dd>{formatCents(totals.paid)}</dd></div><div><dt>Despesas previstas</dt><dd>{formatCents(totals.planned)}</dd></div><div><dt>Tarifas Asaas (produção)</dt><dd>{formatCents(totals.fees)}</dd></div><div className={totals.result - totals.planned < 0 ? "is-hot" : undefined}><dt>Se pagar as previstas</dt><dd>{formatCents(totals.result - totals.planned)}</dd></div></dl>
              <p className="ob-quiet">Resultado operacional parcial, não saldo bancário. Não desconta impostos sem registro nem tarifas ainda não registradas. Competência das despesas e data dos recebimentos podem divergir.</p></> : <ErrorNote>Não foi possível calcular o resultado deste mês.</ErrorNote>}
          </details>
        </div>

      </div>
    </div>
    <FinanceTools title="Ferramentas relacionadas" items={[
      { label: "Fechamento mensal", description: "Consulte o demonstrativo antes das despesas.", href: `/operador/fechamento?mes=${month}` },
      { label: "Tesouraria", description: "Veja programação de despesas e posição atual da conta Asaas.", href: `/operador/tesouraria?mes=${month}` },
    ]} />
  </div>;
}
