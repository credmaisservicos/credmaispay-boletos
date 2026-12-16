import Link from "next/link";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPagination, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { type Closing } from "@/lib/operator/closing";
import { closingResultCents, shiftMonth } from "@/lib/operator/finance-view";
import { EXPENSE_CATEGORIES, EXPENSE_STATUSES, operatorCostTotals, operatorMonthRange, type OperatorExpense } from "@/lib/operator-modules";
import { COMMERCIAL_PAGE_SIZE, commercialHiddenParams, commercialParams, commercialRange, commercialSearch, commercialUuid } from "@/lib/commercial-reporting";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { moduleExportHref } from "@/lib/module-exports";
import { ExpenseForm, MarkPaidForm } from "./expense-form";
import "./operator-expenses.css";

export default async function CostsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { client, user } = await requireOperatorPermission("finance");
  const params = commercialParams(await searchParams);
  const month = operatorMonthRange(params.mes ?? "") ? params.mes! : todayInBrazil().slice(0, 7);
  const range = commercialRange(params.pagina);
  let query = client.from("operator_expenses").select("id,competence,category,description,amount_cents,status", { count: "exact" }).eq("competence", `${month}-01`).order("created_at", { ascending: false }).order("id", { ascending: false });
  if (params.q) query = query.ilike("description", `%${commercialSearch(params.q)}%`);
  if (params.filtro && params.filtro in EXPENSE_STATUSES) query = query.eq("status", params.filtro);
  if (params.categoria && params.categoria in EXPENSE_CATEGORIES) query = query.eq("category", params.categoria);
  const [{ data, error, count }, closingResult, summaryResult, selectedResult] = await Promise.all([
    query.range(range.from, range.to), client.rpc("monthly_closing", { p_month: `${month}-01` }), client.rpc("operator_treasury_summary", { p_month: `${month}-01` }),
    commercialUuid(params.editar) ? client.from("operator_expenses").select("id,competence,category,description,amount_cents,status").eq("id", params.editar!).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  const expenses = (data ?? []) as OperatorExpense[];
  const selected = selectedResult.data as OperatorExpense | null;
  const closing = closingResult.data as Closing | null;
  const summary = summaryResult.data as { expenses_paid_cents: number; expenses_planned_cents: number; fees_cents: number } | null;
  const summaryAmounts = summaryResult.error ? null : summary;
  let totals: ReturnType<typeof operatorCostTotals> | null = null;
  if (!closingResult.error && !summaryResult.error && closing && summary) {
    try { totals = operatorCostTotals(closingResultCents(closing), Number(summary.fees_cents), [{ amount_cents: Number(summary.expenses_paid_cents), status: "paid" }, { amount_cents: Number(summary.expenses_planned_cents), status: "planned" }]); } catch { totals = null; }
  }
  const gross = totals ? totals.result + totals.paid + totals.fees : 0;
  const paidShare = gross > 0 && totals ? Math.max(0, Math.min(100, (totals.paid + totals.fees) / gross * 100)) : 0;
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const category = params.categoria && params.categoria in EXPENSE_CATEGORIES ? params.categoria : "";
  const hrefFor = (changes: Record<string, string>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ mes: month, categoria: params.categoria ?? "", filtro: params.filtro ?? "", q: params.q ?? "", ...changes })) if (value) search.set(key, value);
    return `/operador/custos?${search}`;
  };
  const pages = Math.max(1, Math.ceil((count ?? 0) / COMMERCIAL_PAGE_SIZE));

  return <AdminScreen>
    <AdminHeading eyebrow="Financeiro · Despesas" title="Custos operacionais" description={`Competência de ${monthLabel}. Registros internos não movimentam valores da loja.`} actions={<Link className="a2-button" href="/operador/financeiro">Financeiro</Link>} />
    {params.salvo && <AdminAlert tone="success">Despesa salva.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{params.erro === "preview" ? "Prévia: os registros não são gravados." : params.erro === "dados" ? "Confira a competência, a descrição e o valor positivo com até duas casas decimais." : "Não foi possível salvar. Confira sua permissão e tente novamente."}</AdminAlert>}
    <AdminPanel title="Competência" description="Escolha o mês dos registros e valores exibidos.">
      <div className="a2-expense-month"><Link className="a2-button" href={hrefFor({ mes: shiftMonth(month, -1), pagina: "" })}>← Mês anterior</Link><form method="get"><label className="screen-reader-only" htmlFor="expense-month">Competência</label><input id="expense-month" type="month" name="mes" defaultValue={month} required /><button className="a2-button is-primary" type="submit">Ver mês</button></form><Link className="a2-button" href={hrefFor({ mes: shiftMonth(month, 1), pagina: "" })}>Próximo mês →</Link></div>
    </AdminPanel>
    <AdminMetrics><AdminMetric label="Despesas previstas" value={summaryAmounts ? formatCents(Number(summaryAmounts.expenses_planned_cents)) : "Indisponível"} hint="Aguardando pagamento" /><AdminMetric label="Despesas pagas" value={summaryAmounts ? formatCents(Number(summaryAmounts.expenses_paid_cents)) : "Indisponível"} hint="Nesta competência" /><AdminMetric label="Tarifas Asaas" value={summaryAmounts ? formatCents(Number(summaryAmounts.fees_cents)) : "Indisponível"} hint="Movimentações de produção" /></AdminMetrics>
    <AdminPanel title="Nova despesa" description="Registre custos da operação e acompanhe a competência correspondente."><details className="a2-expense-new"><summary className="a2-button is-primary">Registrar despesa</summary><ExpenseForm key={`${user.id}:new:${month}`} returnParams={params} month={month} /></details></AdminPanel>
    {params.editar && (!selected || selectedResult.error) && <AdminAlert tone="warning">Despesa indisponível para edição.</AdminAlert>}
    {selected && <AdminPanel title="Editar despesa" description={`${selected.description} · ${formatCents(Number(selected.amount_cents))}`}><ExpenseForm key={`${user.id}:${selected.id}`} returnParams={params} month={selected.competence.slice(0, 7)} expense={selected} /></AdminPanel>}
    <AdminPanel title="Despesas da competência" description={`${category ? EXPENSE_CATEGORIES[category as keyof typeof EXPENSE_CATEGORIES] : "Todas as categorias"} · ${count ?? 0} registro(s)`}>
      <form method="get" className="a2-expense-filters">
        <input type="hidden" name="mes" value={month} /><label>Buscar descrição<input type="search" name="q" defaultValue={params.q ?? ""} maxLength={120} placeholder="Ex.: aluguel, internet" /></label>
        <label>Categoria<select name="categoria" defaultValue={category}><option value="">Todas</option>{Object.entries(EXPENSE_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Situação<select name="filtro" defaultValue={params.filtro ?? ""}><option value="">Todas</option>{Object.entries(EXPENSE_STATUSES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><button className="a2-button is-primary" type="submit">Filtrar</button>
        {commercialHiddenParams(params, ["q", "categoria", "filtro", "pagina", "editar"]).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      </form>
      {!error && <Link className="a2-text-link" href={moduleExportHref("operador", "custos", { mes: month, q: params.q ?? "", filtro: params.filtro ?? "", categoria: category })}>Baixar relatório CSV · até 5.000 linhas</Link>}
      {error ? <AdminAlert tone="danger">Não foi possível carregar as despesas.</AdminAlert> : expenses.length === 0 ? <AdminEmpty title="Nenhuma despesa neste recorte" description="Altere os filtros ou registre uma despesa para começar." /> : <AdminTable label="Despesas operacionais"><thead><tr><th>Descrição</th><th>Categoria</th><th>Situação</th><th>Valor</th><th>Ações</th></tr></thead><tbody>{expenses.map((expense) => <tr key={expense.id}>
        <td><strong>{expense.description}</strong></td><td>{EXPENSE_CATEGORIES[expense.category]}</td><td><AdminBadge tone={expense.status === "paid" ? "success" : "warning"}>{EXPENSE_STATUSES[expense.status]}</AdminBadge></td><td>{formatCents(Number(expense.amount_cents))}</td>
        <td><div className="a2-expense-actions">{expense.status === "planned" && <details><summary className="a2-button">Registrar pagamento</summary><MarkPaidForm expense={expense} returnParams={params} /></details>}<Link className="a2-button" href={hrefFor({ editar: expense.id })}>Editar</Link></div></td>
      </tr>)}</tbody></AdminTable>}
      {count && count > COMMERCIAL_PAGE_SIZE ? <AdminPagination page={range.page} count={count} pageSize={COMMERCIAL_PAGE_SIZE} label="Despesas" href={(next) => hrefFor({ pagina: String(next) })} /> : null}
      {pages > 1 && <span className="screen-reader-only">Página {range.page} de {pages}</span>}
    </AdminPanel>
    <AdminPanel title="Efeito no resultado" description="Estimativa operacional com recebimentos, antecipações, mensalidades, despesas e tarifas.">
      {totals ? <><div className="a2-expense-result"><strong className={totals.result < 0 ? "is-negative" : ""}>{formatCents(totals.result)}</strong><span>Resultado depois das despesas pagas e tarifas</span></div><div className="a2-expense-meter" role="img" aria-label={`Despesas pagas e tarifas consomem ${Math.round(paidShare)}% do resultado bruto`}><i style={{ width: `${paidShare}%` }} /></div><dl className="a2-expense-totals"><div><dt>Despesas pagas</dt><dd>{formatCents(totals.paid)}</dd></div><div><dt>Despesas previstas</dt><dd>{formatCents(totals.planned)}</dd></div><div><dt>Tarifas Asaas</dt><dd>{formatCents(totals.fees)}</dd></div><div><dt>Resultado se pagar as previstas</dt><dd>{formatCents(totals.result - totals.planned)}</dd></div></dl><p className="a2-muted">Resultado parcial, não saldo bancário. Não inclui impostos sem registro ou tarifas ainda não lançadas; competência e data de recebimento podem divergir.</p></> : <AdminAlert tone="warning">Não foi possível calcular o resultado deste mês.</AdminAlert>}
    </AdminPanel>
  </AdminScreen>;
}
