import { ModuleExportLink } from "@/components/module-export-link";
import { commercialParams,commercialRange, commercialSearch, commercialUuid } from "@/lib/commercial-reporting";
import { CommercialFilters, CommercialPagination } from "@/components/commercial-reporting-filters";
import Link from "next/link";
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
  // Whole month by category for the menu (the list is paged and filtered). Cancelled expenses do not count.
  const { data: monthRows } = await client.from("operator_expenses").select("category, amount_cents, status").eq("competence", `${month}-01`).limit(5000);
  const live = ((monthRows ?? []) as { category: string; amount_cents: number; status: string }[]).filter((row) => row.status !== "cancelled");
  const byCategory = Object.entries(EXPENSE_CATEGORIES).map(([key, label]) => ({ key, label: String(label), cents: live.filter((row) => row.category === key).reduce((sum, row) => sum + Number(row.amount_cents), 0), count: live.filter((row) => row.category === key).length }));
  const monthCents = byCategory.reduce((sum, item) => sum + item.cents, 0);
  const categoryMax = Math.max(1, ...byCategory.map((item) => item.cents));
  const selected=selectedResult.data as OperatorExpense|null;
  const closing = closingResult.data as Closing | null;
  const summary = summaryResult.data as { expenses_paid_cents: number; expenses_planned_cents: number; fees_cents: number } | null;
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
    <header className="ob-hello">
      <div><p>Despesas da CredMaisPay por competência e resultado após custos registrados.</p><h1>Custos operacionais</h1></div>
      <div className="ob-acts"><Link href="/operador/tesouraria" className="ob-btn">Ver tesouraria</Link></div>
    </header>
    {params.salvo && <div className="info-banner" role="status">Despesa salva.</div>}
    {params.erro && <ErrorNote>{params.erro === "preview" ? "Pré-visualização: registros não são gravados." : params.erro === "dados" ? "Confira competência, descrição e valor positivo com até duas casas decimais." : "Não foi possível salvar. Confira sua permissão e tente novamente."}</ErrorNote>}

    <div className="cu-layout">
      <aside className="ob-card cu-menu" aria-label="Competência e categorias">
        <nav className="cu-months" aria-label="Competência">
          <Link className="ob-arrow" href={hrefFor({ mes: shiftMonth(month, -1), pagina: "" })} aria-label="Mês anterior"><ChevronLeft size={16} aria-hidden="true" /></Link>
          <form method="get"><label className="screen-reader-only" htmlFor="cu-month">Competência</label><input id="cu-month" type="month" name="mes" defaultValue={month} required className="month-input" /><button className="ob-chip" type="submit">Ver mês</button></form>
          <Link className="ob-arrow" href={hrefFor({ mes: shiftMonth(month, 1), pagina: "" })} aria-label="Próximo mês"><ChevronRight size={16} aria-hidden="true" /></Link>
        </nav>
        <div><small className="ob-label">Despesas de {monthLabel}</small><strong className="ob-big"><CountUp value={monthCents} format="brl" /></strong></div>
        <ul className="ob-bars cu-cats" aria-label="Categorias">
          <li><Link href={hrefFor({ categoria: "", pagina: "" })} aria-current={!category ? "page" : undefined}><span>Todas</span><span className="ob-track"><i className="om-grow" style={{ width: monthCents ? "100%" : "0%" }} /></span><b>{live.length}</b></Link></li>
          {byCategory.map((item) => <li key={item.key}><Link href={hrefFor({ categoria: item.key, pagina: "" })} aria-current={category === item.key ? "page" : undefined} title={formatCents(item.cents)}><span>{item.label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${item.cents / categoryMax * 100}%` }} /></span><b>{item.count}</b></Link></li>)}
        </ul>
        <ModuleExportLink area="operador" module="custos" params={params} />
      </aside>

      <div className="cu-main">
        <div className="cu-form-row">
          <section className="ob-card" aria-labelledby="cu-new"><div className="ob-head"><div><h2 id="cu-new">Nova despesa</h2><p>Competência {monthLabel}</p></div></div><ExpenseForm key={`${user.id}:new:${month}`} returnParams={params} month={month} /></section>
          <section className="ob-card ob-dark cu-effect" aria-labelledby="cu-effect-title">
            <div className="ob-head"><div><h2 id="cu-effect-title">Efeito no resultado</h2><p>Base do fechamento: recebimentos − antecipações geradas + mensalidades recebidas</p></div></div>
            {totals ? <>
              <strong className={`ob-big${totals.result < 0 ? " cu-negative" : ""}`}><CountUp value={totals.result} format="brl" /></strong>
              <span className="cu-cut" role="img" aria-label={`Despesas pagas e tarifas consomem ${Math.round(cutPercent)}% do resultado bruto de ${formatCents(gross)}`}><i className="om-grow" style={{ width: `${cutPercent}%` }} /></span>
              <p className="ob-label">Resultado depois das despesas pagas e tarifas. Elas consomem {Math.round(cutPercent)}% do bruto de {formatCents(gross)}.</p>
              <dl className="cu-sums"><div><dt>Despesas pagas</dt><dd>{formatCents(totals.paid)}</dd></div><div><dt>Despesas previstas</dt><dd>{formatCents(totals.planned)}</dd></div><div><dt>Tarifas Asaas (produção)</dt><dd>{formatCents(totals.fees)}</dd></div><div className={totals.result - totals.planned < 0 ? "is-hot" : undefined}><dt>Se pagar as previstas</dt><dd>{formatCents(totals.result - totals.planned)}</dd></div></dl>
              <p className="ob-quiet">Resultado operacional parcial, não saldo bancário. Não desconta impostos sem registro nem tarifas ainda não registradas. Competência das despesas e data dos recebimentos podem divergir.</p></> : <ErrorNote>Não foi possível calcular o resultado deste mês.</ErrorNote>}
          </section>
        </div>
        {params.editar&&(!selected||selectedResult.error)&&<ErrorNote>Despesa indisponível para edição.</ErrorNote>}
        {selected&&<section className="ob-card" aria-labelledby="cu-selected"><div className="ob-head"><div><h2 id="cu-selected">Despesa selecionada</h2></div></div><ExpenseForm key={`${user.id}:${selected.id}`} returnParams={params} month={selected.competence.slice(0,7)} expense={selected}/></section>}

        <section className="ob-card" aria-labelledby="cu-list">
          <div className="ob-head"><div><h2 id="cu-list">Despesas do mês</h2><p>{category ? EXPENSE_CATEGORIES[category as keyof typeof EXPENSE_CATEGORIES] : "Todas as categorias"} · mais recentes primeiro</p></div><span className="ob-chip is-on">{count ?? 0}</span></div>
          <CommercialFilters params={params} dates={false} stages={EXPENSE_STATUSES} />
          {error ? <ErrorNote retry>Não foi possível carregar as despesas.</ErrorNote> : expenses.length === 0 ? <div className="cu-empty"><strong>Nenhuma despesa registrada nesta competência</strong><span>Lance as despesas fixas e variáveis do mês no formulário acima. Elas entram no resultado depois dos custos e na tesouraria.</span><Link className="ob-btn is-dark" href="/operador/tesouraria">Ver tesouraria</Link></div> : <ul className="cu-list">{expenses.map(expense => <li key={expense.id} className={`cu-item is-${expense.status}`}>
            <div className="cu-item-main"><strong>{expense.description}</strong><small>{EXPENSE_CATEGORIES[expense.category]}</small></div>
            <span className="cu-status">{EXPENSE_STATUSES[expense.status]}</span>
            <b className="cu-amount">{formatCents(Number(expense.amount_cents))}</b>
            <div className="cu-acts">{expense.status === "planned" && <MarkPaidForm expense={expense} returnParams={params} />}</div>
            <details className="cu-edit"><summary className="disclosure-button">Editar</summary><ExpenseForm key={`${user.id}:${expense.id}`} returnParams={params} month={month} expense={expense} /></details>
          </li>)}</ul>}
          <CommercialPagination path="/operador/custos" params={params} page={range.page} count={count??0}/>
        </section>
      </div>
    </div>
  </div>;
}
