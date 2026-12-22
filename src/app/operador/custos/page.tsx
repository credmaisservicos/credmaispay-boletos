import Link from "next/link";
import { requireOperatorPermission } from "@/lib/operator/context";
import { EXPENSE_CATEGORIES, EXPENSE_STATUSES, operatorMonthRange, type OperatorExpense } from "@/lib/operator-modules";
import { commercialParams, commercialRange, commercialSearch } from "@/lib/commercial-reporting";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { ExpenseForm, MarkPaidForm } from "./expense-form";

export default async function CostsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { client, user } = await requireOperatorPermission("finance");
  const params = commercialParams(await searchParams);
  const current = todayInBrazil().slice(0, 7);
  const month = params.mes && operatorMonthRange(params.mes) ? params.mes : current;
  const range = commercialRange(params.pagina);
  const category = params.categoria && params.categoria in EXPENSE_CATEGORIES ? params.categoria : "";
  let query = client
    .from("operator_expenses")
    .select("id,competence,category,description,amount_cents,status", { count: "exact" })
    .eq("competence", `${month}-01`)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (params.q) query = query.ilike("description", `%${commercialSearch(params.q)}%`);
  if (params.filtro && params.filtro in EXPENSE_STATUSES) query = query.eq("status", params.filtro);
  if (category) query = query.eq("category", category);
  const [{ data, error, count }, summary] = await Promise.all([
    query.range(range.from, range.to),
    client.rpc("operator_treasury_summary", { p_month: `${month}-01` }),
  ]);
  const editing = params.editar
    ? await client
        .from("operator_expenses")
        .select("id,competence,category,description,amount_cents,status")
        .eq("id", params.editar)
        .maybeSingle()
    : { data: null };
  const editingExpense = (editing.data ?? null) as OperatorExpense | null;
  const expenses = (data ?? []) as OperatorExpense[];
  const summaryData = summary.error
    ? null
    : (summary.data as { expenses_paid_cents: number; expenses_planned_cents: number; fees_cents: number } | null);
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-15T12:00:00Z`),
  );
  const href = (next: Record<string, string>) => {
    const url = new URLSearchParams({
      mes: month,
      ...(params.q ? { q: params.q } : {}),
      ...(category ? { categoria: category } : {}),
      ...(params.filtro ? { filtro: params.filtro } : {}),
      ...next,
    });
    return `/operador/custos?${url}`;
  };
  return (
    <>
      <div className="screen-head">
        <div className="titles">
          <h1>Despesas</h1>
          <p className="lede">Contas da CredCompras no mês.</p>
        </div>
        <div className="head-actions">
          <details className="op-menu">
            <summary className="btn btn-primary">＋ Lançar despesa</summary>
            <div className="menu" style={{ minWidth: 340, padding: 14 }}>
              <ExpenseForm key={`${user.id}:new:${month}`} returnParams={params} month={month} />
            </div>
          </details>
        </div>
      </div>
      <div className="metrics">
        <div className="metric">
          <div className="m-label">Despesas de {label}</div>
          <div className="m-value">
            {summaryData
              ? formatCents(Number(summaryData.expenses_paid_cents) + Number(summaryData.expenses_planned_cents))
              : "Indisponível"}
          </div>
          <div className="m-note">somando pagas e a pagar</div>
        </div>
        <div className="metric">
          <div className="m-label">Já pagas</div>
          <div className="m-value">{summaryData ? formatCents(Number(summaryData.expenses_paid_cents)) : "Indisponível"}</div>
          <div className="m-note">despesas quitadas</div>
        </div>
        <div className="metric">
          <div className="m-label">A pagar</div>
          <div className="m-value">{summaryData ? formatCents(Number(summaryData.expenses_planned_cents)) : "Indisponível"}</div>
          <div className="m-note">despesas previstas</div>
        </div>
      </div>
      <div className="card">
        <div className="toolbar">
          <span className="section-sub">Competência: {label}</span>
          <span style={{ flex: 1 }} />
          <form action="/operador/custos" method="get" className="search-box">
            <label htmlFor="expense-month">Mês</label>
            <input id="expense-month" type="month" name="mes" defaultValue={month} max={current} />
            <input className="input" name="q" defaultValue={params.q ?? ""} placeholder="Buscar despesa" />
            <button className="btn btn-sm" type="submit">
              Buscar
            </button>
          </form>
        </div>
        {error ? (
          <div className="empty">
            <h3>Despesas indisponíveis</h3>
            <p>Não foi possível carregar as despesas deste mês.</p>
          </div>
        ) : expenses.length ? (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Despesa</th>
                  <th className="r">Valor</th>
                  <th>Vencimento</th>
                  <th>Situação</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((expense) => (
                  <tr key={expense.id}>
                    <td>
                      <div className="cell-main">{expense.description}</div>
                      <div className="cell-sub">{EXPENSE_CATEGORIES[expense.category]}</div>
                    </td>
                    <td className="r strong">{formatCents(Number(expense.amount_cents))}</td>
                    <td>—</td>
                    <td>
                      <span
                        className={`badge ${expense.status === "paid" ? "b-green" : expense.status === "planned" ? "b-blue" : "b-orange"}`}
                      >
                        {EXPENSE_STATUSES[expense.status]}
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        {expense.status === "planned" ? (
                          <details className="op-menu">
                            <summary className="btn btn-sm btn-green">Pagar</summary>
                            <div className="menu" style={{ minWidth: 300, padding: 14 }}>
                              <MarkPaidForm expense={expense} returnParams={params} />
                            </div>
                          </details>
                        ) : (
                          <span className="muted">—</span>
                        )}
                        <details className="op-menu">
                          <summary className="btn btn-sm">Mais</summary>
                          <div className="menu">
                            <Link href={href({ editar: expense.id })}>Editar despesa</Link>
                            <a href={`/operador/custos/exportar?mes=${month}`}>Exportar recorte</a>
                          </div>
                        </details>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="table-foot">
              Mostrando {expenses.length} despesas · {count ?? "—"} registros.
            </div>
          </div>
        ) : (
          <div className="empty">
            <h3>Nenhuma despesa neste recorte</h3>
            <p>Altere os filtros ou lance uma despesa.</p>
          </div>
        )}
      </div>
      {editingExpense && (
        <ExpenseForm key={`${user.id}:edit:${editingExpense.id}:${month}`} expense={editingExpense} returnParams={params} month={month} />
      )}
    </>
  );
}
