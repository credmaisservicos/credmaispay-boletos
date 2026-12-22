import Link from "next/link";
import type { ReactNode } from "react";
import { AdminAlert, AdminEmpty, AdminPanel, AdminPagination, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { addDays, daysSince, monthBefore } from "@/lib/ui/dates";
import { formatCents, formatDateTime, formatDay, todayInBrazil, waitLabel } from "@/lib/ui/labels";
import type { MonthRow } from "@/lib/queries/reports";
import { ProtoCard, ProtoHead, ProtoMetric } from "@/components/op/proto-primitives";

const RedeHead = ({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: string;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
}) => (
  <header className="screen-head">
    <div className="titles">
      {eyebrow && <div className="small muted">{eyebrow}</div>}
      <h1>{title}</h1>
      {description && <p className="lede">{description}</p>}
    </div>
    {actions && <div className="head-actions">{actions}</div>}
  </header>
);
const RedeMetrics = ({ children }: { children: ReactNode }) => <div className="metrics">{children}</div>;
const RedeMetric = ({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "attn" | "risk" }) => (
  <article className={`metric${tone ? ` ${tone}` : ""}`}>
    <div className="m-label">{label}</div>
    <div className="m-value">{value}</div>
    {note && <div className="m-note">{note}</div>}
  </article>
);

type StoreRow = {
  store_id: string;
  store_name: string;
  store_active: boolean;
  applications: number;
  approved: number;
  rejected: number;
  cancelled: number;
  avg_review_minutes: number | null;
  sales: number;
  sold_cents: number;
  received_cents: number;
  credmais_share_cents: number;
  open_cents: number;
  overdue_cents: number;
  payout_pending_cents: number;
  payout_completed_cents: number;
};

const PERIODS = [
  { key: "30", label: "30 dias", days: 30 },
  { key: "90", label: "90 dias", days: 90 },
  { key: "365", label: "12 meses", days: 365 },
] as const;
const percent = (part: number, total: number) => (total ? `${(Math.round((part / total) * 1000) / 10).toLocaleString("pt-BR")}%` : "—");
const minutes = (value: number | null) =>
  value == null ? "—" : value < 60 ? `${Math.round(value)} min` : `${(Math.round(value / 6) / 10).toLocaleString("pt-BR")} h`;
const integer = new Intl.NumberFormat("pt-BR");

export default async function OperatorDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; desde?: string; q?: string; pagina?: string; ordem?: string; direcao?: string }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const today = todayInBrazil();
  const customStart = typeof params.desde === "string" ? params.desde : "";
  const customDays = daysSince(customStart, today);
  const period = customDays
    ? { key: "custom", label: `Desde ${formatDay(customStart)}`, days: customDays }
    : (PERIODS.find((item) => item.key === params.periodo) ?? PERIODS[0]);
  const since = addDays(today, -period.days);
  const previousSince = addDays(since, -period.days);
  const head = { count: "exact" as const, head: true };
  const [
    { data, error },
    { data: wider, error: comparisonError },
    { data: reviewTimes, error: reviewError },
    { data: team, error: teamError },
    { data: series, error: seriesError },
    { data: reconciliation, error: reconciliationError },
    payments,
    periodFinancial,
    submitted,
    waiting,
    documents,
    support,
    customerSupport,
    payouts,
    advancesWaiting,
    recent,
  ] = await Promise.all([
    client.rpc("operator_dashboard", { p_since: since }),
    client.rpc("operator_dashboard", { p_since: previousSince }),
    client.rpc("operator_review_times", { p_since: since }),
    client.rpc("operator_team"),
    client.rpc("operator_monthly_series", { p_months: 12, p_store_id: null }),
    client.rpc("operator_reconciliation_summary"),
    client.rpc("financial_report", { p_from: `${monthBefore(today, 11)}-01`, p_to: today }),
    client.rpc("financial_report", { p_from: since, p_to: today }),
    client.from("applications").select("id", head).eq("status", "submitted"),
    client.from("applications").select("id", head).eq("status", "submitted").eq("customer_waiting", true),
    client.from("applications").select("id", head).eq("status", "needs_information"),
    client.from("support_tickets").select("id", head).eq("status", "open"),
    client.from("customer_requests").select("id", head).eq("status", "open"),
    client.from("store_payouts").select("id", head).eq("status", "failed"),
    client.from("store_payouts").select("id", head).eq("source", "advance").eq("status", "awaiting_approval"),
    client
      .from("applications")
      .select("id, protocol, store_id, proposed_sale_amount_cents, submitted_at, customer_waiting")
      .eq("status", "submitted")
      .order("customer_waiting", { ascending: false })
      .order("submitted_at")
      .limit(6),
  ]);

  const rows = ((data ?? []) as StoreRow[]).map(
    (row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key,
          typeof value === "string" && /_cents$|^(applications|approved|rejected|cancelled|sales)$/.test(key) ? Number(value) : value,
        ]),
      ) as StoreRow,
  );
  const total = (key: keyof StoreRow) => rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
  const totalFrom = (source: unknown, key: keyof StoreRow) =>
    ((source ?? []) as StoreRow[]).reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
  const delta = (key: keyof StoreRow, money = false) => {
    if (comparisonError) return "Comparação indisponível";
    const previous = totalFrom(wider, key) - total(key);
    const difference = total(key) - previous;
    if (!previous && !total(key)) return "Sem movimento nos dois períodos";
    return `${difference >= 0 ? "+" : "−"}${money ? formatCents(Math.abs(difference)) : integer.format(Math.abs(difference))} vs. período anterior`;
  };
  const role = membership.operator_role;
  const storeName = new Map(rows.map((row) => [row.store_id, row.store_name]));
  const open = total("open_cents");
  const overdue = total("overdue_cents");
  const sales = total("sales");
  const approved = total("approved");
  const received = total("applications");
  const decided = approved + total("rejected");
  const exceptions = ((reconciliation ?? []) as { item_count: number; amount_cents: number }[]).reduce(
    (sum, row) => ({ count: sum.count + Number(row.item_count), amount: sum.amount + Number(row.amount_cents) }),
    { count: 0, amount: 0 },
  );
  const reviewRows = (reviewTimes ?? []) as { operator_id: string; decisions: number; avg_minutes: number | null }[];
  const operatorEmail = new Map(((team ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const operatorRows = reviewRows.map((row) => ({
    id: row.operator_id,
    name: operatorEmail.get(row.operator_id) ?? "Operador",
    count: Number(row.decisions),
    avg: row.avg_minutes == null ? null : Number(row.avg_minutes),
  }));
  const receivedByMonth = new Map(
    ((payments.data ?? []) as MonthRow[]).map((row) => [
      row.month.slice(0, 7),
      Number(row.entries_received_cents) + Number(row.installments_received_cents),
    ]),
  );
  const periodReceived = periodFinancial.error
    ? null
    : ((periodFinancial.data ?? []) as MonthRow[]).reduce(
        (sum, row) => sum + Number(row.entries_received_cents) + Number(row.installments_received_cents),
        0,
      );
  const monthRows = ((series ?? []) as { month: string; approved: number; rejected: number; sold_cents: number }[]).map((row) => ({
    key: row.month.slice(0, 7),
    label: new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${row.month.slice(0, 10)}T12:00:00Z`),
    ),
    sold: Number(row.sold_cents),
    received: receivedByMonth.get(row.month.slice(0, 7)),
    approved: Number(row.approved),
    rejected: Number(row.rejected),
  }));
  const periodsWithSales = rows.filter((row) => row.avg_review_minutes !== null && row.applications > 0);
  const avgReview = periodsWithSales.length
    ? periodsWithSales.reduce((sum, row) => sum + Number(row.avg_review_minutes) * row.applications, 0) /
      periodsWithSales.reduce((sum, row) => sum + row.applications, 0)
    : null;
  const normalized = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR");
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const sorts: Record<string, (row: StoreRow) => number> = {
    vendido: (row) => row.sold_cents,
    recebido: (row) => row.received_cents,
    aberto: (row) => row.open_cents,
    vencido: (row) => row.overdue_cents,
    aprovacao: (row) => (row.approved + row.rejected ? row.approved / (row.approved + row.rejected) : -1),
  };
  const order = typeof params.ordem === "string" && Object.hasOwn(sorts, params.ordem) ? params.ordem : "";
  const direction = params.direcao === "asc" ? "asc" : "desc";
  const sortState = (key: string) => (order === key ? (direction === "asc" ? "ascending" : "descending") : undefined);
  const matched = rows.filter((row) => normalized(row.store_name).includes(normalized(search)));
  const filtered = order ? [...matched].sort((a, b) => (direction === "asc" ? 1 : -1) * (sorts[order](a) - sorts[order](b))) : matched;
  const pages = Math.max(1, Math.ceil(filtered.length / 20));
  const page = Math.min(
    pages,
    typeof params.pagina === "string" && /^\d{1,5}$/.test(params.pagina) ? Math.max(1, Number(params.pagina)) : 1,
  );
  const visible = filtered.slice((page - 1) * 20, page * 20);
  const periodQuery: Record<string, string> = customDays ? { desde: customStart } : { periodo: period.key };
  const query = { ...periodQuery, ...(search ? { q: search } : {}), ...(order ? { ordem: order, direcao: direction } : {}) };
  const pageHref = (next: number) => `/operador/painel?${new URLSearchParams({ ...query, pagina: String(next) })}#lojas`;
  const sortHref = (key: string) =>
    `/operador/painel?${new URLSearchParams({ ...periodQuery, ...(search ? { q: search } : {}), ordem: key, direcao: order === key && direction === "desc" ? "asc" : "desc" })}#lojas`;
  const failed = [
    [submitted, "fila"],
    [waiting, "clientes na loja"],
    [documents, "documentos pendentes"],
    [support, "suporte das lojas"],
    [customerSupport, "atendimento dos clientes"],
    [payouts, "falhas de antecipação"],
    [advancesWaiting, "antecipações a aprovar"],
    [periodFinancial, "resultado financeiro"],
  ].flatMap(([result, label]) => ((result as { error?: unknown }).error ? [label] : []));
  const priorities = [
    { href: "/operador/fila?filtro=na-loja", label: "Clientes esperando na loja", result: waiting },
    { href: "/operador/fila?filtro=aguardando", label: "Aguardando primeira análise", result: submitted },
    { href: "/operador/fila?filtro=informacao", label: "Aguardando informações da loja", result: documents },
    { href: "/operador/repasses?filtro=falhas", label: "Antecipações com falha", result: payouts },
    { href: "/operador/repasses", label: "Antecipações a aprovar", result: advancesWaiting },
    { href: "/operador/caixa", label: "Atendimentos sem resposta", result: null },
  ];
  const recentError = recent.error;
  const recentRows = recent.data ?? [];

  if (false)
    return (
      <AdminScreen>
        <ProtoHead
          title="Painel gerencial"
          lede="O que precisa de atenção agora, o resultado do período e como a operação está performando."
          actions={
            <>
              <Link className="btn" href="/operador/caixa">
                Abrir caixa de entrada
              </Link>
              <Link className="btn" href="/operador/fila">
                Abrir fila de análise
              </Link>
            </>
          }
        />
        <div className="metrics">
          <ProtoMetric
            label="Vendas da rede no período"
            value={formatCents(total("sold_cents"))}
            note={`${integer.format(sales)} vendas`}
          />
          <ProtoMetric label="Recebido no período" value={formatCents(total("received_cents"))} note="Entradas e parcelas pagas" />
          <ProtoMetric label="Carteira em aberto" value={formatCents(open)} note="Saldo de parcelas não quitadas" />
          <ProtoMetric
            label="Parcelas vencidas"
            value={formatCents(overdue)}
            note={`${percent(overdue, open)} da carteira atual`}
            tone="attn"
          />
        </div>
        <div className="grid-main-side">
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <ProtoCard title="Atenção agora">
              <div className="task-list">
                {priorities.slice(0, 3).map(({ href, label, result }) => (
                  <Link className="task-row" href={href} key={label}>
                    <span className="task-body">
                      <strong className="task-title">{label}</strong>
                      <span className="task-sub">
                        {result && (result as { error?: unknown }).error
                          ? "Indisponível"
                          : integer.format((result as { count?: number | null } | null)?.count ?? 0)}
                      </span>
                    </span>
                    <span className="btn btn-sm">Ver</span>
                  </Link>
                ))}
              </div>
            </ProtoCard>
            <ProtoCard title="Desempenho da operação" subtitle="Período selecionado">
              <dl className="a2-dashboard-facts">
                <div>
                  <dt>Solicitações recebidas</dt>
                  <dd>{integer.format(received)}</dd>
                </div>
                <div>
                  <dt>Decididas</dt>
                  <dd>{integer.format(decided)}</dd>
                </div>
                <div>
                  <dt>Vendas concluídas</dt>
                  <dd>{integer.format(sales)}</dd>
                </div>
                <div>
                  <dt>Tempo médio de análise</dt>
                  <dd>{minutes(avgReview)}</dd>
                </div>
              </dl>
            </ProtoCard>
          </div>
          <ProtoCard title="Resultados por loja" subtitle="Vendido no período">
            <div style={{ marginTop: 12 }}>
              {rows
                .filter((row) => row.store_active)
                .slice(0, 8)
                .map((row) => (
                  <div className="bar-row" key={row.store_id}>
                    <span className="muted">{row.store_name}</span>
                    <span className="bar-track">
                      <span
                        className="bar-fill"
                        style={{
                          display: "block",
                          width: `${Math.min(100, Math.round((row.sold_cents / Math.max(1, total("sold_cents"))) * 100))}%`,
                        }}
                      />
                    </span>
                    <b className="money">{formatCents(row.sold_cents)}</b>
                  </div>
                ))}
            </div>
            <Link className="btn btn-sm" href="/operador/relatorios">
              Ver resultados completos
            </Link>
          </ProtoCard>
        </div>
      </AdminScreen>
    );
  return (
    <AdminScreen>
      <div className="rede-screen">
        <RedeHead
          eyebrow="Operação"
          title="Painel gerencial"
          description="Prioridades da equipe, resultados financeiros e desempenho das lojas."
          actions={
            <>
              <Link className="btn btn-primary" href="/operador/caixa">
                Abrir caixa de entrada
              </Link>
              {operatorCan(role, "credit") && (
                <Link className="btn" href="/operador/fila">
                  Abrir fila de análise
                </Link>
              )}
              {operatorCan(role, "finance") && (
                <a className="btn" href={`/operador/painel/exportar?${new URLSearchParams(periodQuery)}`}>
                  Exportar CSV
                </a>
              )}
            </>
          }
        />
        {failed.length > 0 && <AdminAlert tone="warning">Algumas consultas estão indisponíveis: {failed.join(", ")}.</AdminAlert>}
        {error && <AdminAlert tone="danger">Indicadores e carteira indisponíveis. Atualize a página para tentar novamente.</AdminAlert>}

        <AdminPanel title="Atenção agora" description="Itens que podem exigir ação da equipe.">
          <div className="card">
            <div className="task-list">
              {priorities.map(({ href, label, result }) => {
                const count = result ? (result as { count?: number | null }).count : (support.count ?? 0) + (customerSupport.count ?? 0);
                const failedQuery = result ? Boolean((result as { error?: unknown }).error) : support.error || customerSupport.error;
                return (
                  <Link className="a2-priority-link" href={href} key={label}>
                    <span>{label}</span>
                    <strong>{failedQuery ? "—" : integer.format(count ?? 0)}</strong>
                  </Link>
                );
              })}
            </div>
          </div>
        </AdminPanel>

        <AdminPanel
          title="Próximas análises"
          description="Até seis solicitações, priorizando quem está esperando na loja e depois as mais antigas."
          actions={
            <Link className="a2-button" href="/operador/fila">
              Ver fila completa
            </Link>
          }
        >
          {recentError ? (
            <AdminAlert tone="danger">Não foi possível carregar as solicitações.</AdminAlert>
          ) : recentRows.length === 0 ? (
            <AdminEmpty title="Nenhuma solicitação aguardando análise" />
          ) : (
            <AdminTable label="Próximas solicitações para análise">
              <thead>
                <tr>
                  <th>Protocolo</th>
                  <th>Loja</th>
                  <th>Valor</th>
                  <th>Tempo de espera</th>
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                {recentRows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {row.protocol}
                      {row.customer_waiting && <small>Cliente esperando na loja</small>}
                    </td>
                    <td>{storeName.get(row.store_id) ?? "Loja"}</td>
                    <td>{formatCents(Number(row.proposed_sale_amount_cents))}</td>
                    <td>{row.submitted_at ? waitLabel(row.submitted_at) : "Aguardando análise"}</td>
                    <td>
                      <Link className="a2-text-link" href={`/operador/solicitacoes/${row.id}`}>
                        {operatorCan(role, "credit") ? "Analisar" : "Abrir"}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </AdminTable>
          )}
        </AdminPanel>

        <AdminPanel
          title="Resultados"
          description={`Período: ${period.label}. Dados desde ${formatDay(since)}; consulta em ${formatDateTime(new Date().toISOString())}.`}
        >
          <form className="a2-filter-form" method="get">
            {search && <input type="hidden" name="q" value={search} />}
            {order && (
              <>
                <input type="hidden" name="ordem" value={order} />
                <input type="hidden" name="direcao" value={direction} />
              </>
            )}
            <label className="a2-field" htmlFor="dashboard-period">
              <span>Período</span>
              <select id="dashboard-period" name="periodo" defaultValue={customDays ? "custom" : period.key}>
                {PERIODS.map((item) => (
                  <option value={item.key} key={item.key}>
                    {item.label}
                  </option>
                ))}
                <option value="custom">Desde uma data</option>
              </select>
            </label>
            <label className="a2-field" htmlFor="dashboard-since">
              <span>Data inicial</span>
              <input
                id="dashboard-since"
                type="date"
                name="desde"
                min={addDays(today, -730)}
                max={addDays(today, -1)}
                defaultValue={customDays ? customStart : ""}
              />
            </label>
            <button className="a2-button is-primary" type="submit">
              Aplicar período
            </button>
          </form>
          {!error && (
            <RedeMetrics>
              <RedeMetric
                label="Vendas financiadas"
                value={formatCents(total("sold_cents"))}
                note={`${integer.format(sales)} venda(s) · ${delta("sold_cents", true)}`}
              />
              <RedeMetric
                label="Recebido no período"
                value={periodReceived == null ? "Indisponível" : formatCents(periodReceived)}
                note="Entradas e parcelas pagas no período"
              />
              <RedeMetric label="Carteira em aberto" value={formatCents(open)} note="Saldo atual de parcelas não quitadas" />
              <RedeMetric
                label="Parcelas vencidas"
                value={formatCents(overdue)}
                note={`${percent(overdue, open)} da carteira atual`}
                tone="attn"
              />
            </RedeMetrics>
          )}
        </AdminPanel>

        {!error && (
          <div className="grid-2">
            <AdminPanel title="Indicadores do período" description="Volume de propostas, decisões e valores de operação.">
              <dl className="a2-dashboard-facts">
                <div>
                  <dt>Solicitações recebidas</dt>
                  <dd>{integer.format(received)}</dd>
                </div>
                <div>
                  <dt>Decididas</dt>
                  <dd>
                    {integer.format(decided)} · {percent(decided, received)}
                  </dd>
                </div>
                <div>
                  <dt>Aprovadas</dt>
                  <dd>
                    {integer.format(approved)} · {percent(approved, decided)}
                  </dd>
                </div>
                <div>
                  <dt>Vendas concluídas</dt>
                  <dd>{integer.format(sales)}</dd>
                </div>
                <div>
                  <dt>Taxa de aprovação</dt>
                  <dd>{percent(approved, decided)}</dd>
                </div>
                <div>
                  <dt>Tempo médio de análise</dt>
                  <dd>{minutes(avgReview)}</dd>
                </div>
                <div>
                  <dt>Antecipações a enviar</dt>
                  <dd>{formatCents(total("payout_pending_cents"))}</dd>
                </div>
                <div>
                  <dt>Antecipado no período</dt>
                  <dd>
                    {formatCents(total("payout_completed_cents"))} · {delta("payout_completed_cents", true)}
                  </dd>
                </div>
                <div>
                  <dt>Recebido menos antecipações</dt>
                  <dd>{formatCents(total("credmais_share_cents"))}</dd>
                </div>
                <div>
                  <dt>Exceções de dinheiro</dt>
                  <dd>
                    {reconciliationError ? "Indisponível" : `${integer.format(exceptions.count)} · ${formatCents(exceptions.amount)}`}
                  </dd>
                </div>
              </dl>
              {reconciliationError && <AdminAlert tone="warning">Resumo da conciliação indisponível.</AdminAlert>}
            </AdminPanel>
            <AdminPanel title="Análises por operador" description="Primeira decisão registrada por solicitação no período.">
              {reviewError ? (
                <AdminAlert tone="danger">Não foi possível carregar as decisões.</AdminAlert>
              ) : operatorRows.length === 0 ? (
                <AdminEmpty title="Nenhuma decisão neste período" />
              ) : (
                <AdminTable label="Desempenho dos operadores">
                  <thead>
                    <tr>
                      <th>Operador</th>
                      <th>Decisões</th>
                      <th>Tempo médio</th>
                    </tr>
                  </thead>
                  <tbody>
                    {operatorRows.map((row) => (
                      <tr key={row.id}>
                        <td>{row.name}</td>
                        <td>{integer.format(row.count)}</td>
                        <td>{minutes(row.avg)}</td>
                      </tr>
                    ))}
                  </tbody>
                </AdminTable>
              )}
              {teamError && <AdminAlert tone="warning">Os nomes da equipe estão indisponíveis.</AdminAlert>}
            </AdminPanel>
          </div>
        )}

        {!error && (
          <AdminPanel
            title="Movimento mensal"
            description="Vendas e recebimentos dos últimos 12 meses; a aprovação usa o mês de envio da solicitação."
          >
            {seriesError ? (
              <AdminAlert tone="danger">Série mensal indisponível.</AdminAlert>
            ) : (
              <AdminTable label="Vendas, recebimentos e aprovações mensais">
                <thead>
                  <tr>
                    <th>Mês</th>
                    <th>Vendido</th>
                    <th>Recebido</th>
                    <th>Taxa de aprovação</th>
                  </tr>
                </thead>
                <tbody>
                  {monthRows.map((row) => (
                    <tr key={row.key}>
                      <td>{row.label}</td>
                      <td>{formatCents(row.sold)}</td>
                      <td>{payments.error || row.received === undefined ? "Indisponível" : formatCents(row.received)}</td>
                      <td>{percent(row.approved, row.approved + row.rejected)}</td>
                    </tr>
                  ))}
                </tbody>
              </AdminTable>
            )}
          </AdminPanel>
        )}

        {!error && (
          <AdminPanel
            title="Resultados por loja"
            description={`${filtered.length} loja(s) · busca, ordenação e paginação aplicadas nesta lista.`}
          >
            <form className="a2-filter-form" method="get" action="/operador/painel#lojas">
              {Object.entries(periodQuery).map(([name, value]) => (
                <input key={name} type="hidden" name={name} value={value} />
              ))}
              {order && (
                <>
                  <input type="hidden" name="ordem" value={order} />
                  <input type="hidden" name="direcao" value={direction} />
                </>
              )}
              <label className="a2-field" htmlFor="dashboard-store">
                <span>Buscar loja</span>
                <input id="dashboard-store" name="q" type="search" defaultValue={search} maxLength={100} placeholder="Nome da loja" />
              </label>
              <button className="a2-button is-primary" type="submit">
                Buscar
              </button>
              {search && (
                <Link className="a2-button" href={`/operador/painel?${new URLSearchParams(periodQuery)}#lojas`}>
                  Limpar
                </Link>
              )}
            </form>
            {rows.length >= 1000 && (
              <AdminAlert tone="warning">A consulta atingiu o limite de 1.000 lojas; confira o recorte nos relatórios.</AdminAlert>
            )}
            {visible.length === 0 ? (
              <AdminEmpty title={search ? "Nenhuma loja encontrada" : "Nenhuma loja cadastrada"} />
            ) : (
              <AdminTable label="Resultados financeiros por loja">
                <thead>
                  <tr>
                    <th>Loja</th>
                    <th>Solicitações</th>
                    <th aria-sort={sortState("aprovacao")}>
                      <Link className="a2-text-link" href={sortHref("aprovacao")}>
                        Aprovação
                      </Link>
                    </th>
                    <th>Tempo médio</th>
                    <th>Vendas</th>
                    <th aria-sort={sortState("vendido")}>
                      <Link className="a2-text-link" href={sortHref("vendido")}>
                        Vendido
                      </Link>
                    </th>
                    <th aria-sort={sortState("recebido")}>
                      <Link className="a2-text-link" href={sortHref("recebido")}>
                        Recebido
                      </Link>
                    </th>
                    <th aria-sort={sortState("aberto")}>
                      <Link className="a2-text-link" href={sortHref("aberto")}>
                        Em aberto
                      </Link>
                    </th>
                    <th aria-sort={sortState("vencido")}>
                      <Link className="a2-text-link" href={sortHref("vencido")}>
                        Vencido
                      </Link>
                    </th>
                    <th>Antecipações a enviar</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={row.store_id}>
                      <td>
                        <Link className="a2-text-link" href={`/operador/lojas/${row.store_id}`}>
                          {row.store_name}
                        </Link>
                        {!row.store_active && <small>Suspensa</small>}
                      </td>
                      <td>
                        {integer.format(row.applications)}
                        {row.cancelled > 0 && <small>{integer.format(row.cancelled)} cancelada(s)</small>}
                      </td>
                      <td>
                        {percent(row.approved, row.approved + row.rejected)}
                        <small>
                          {row.approved} de {row.approved + row.rejected}
                        </small>
                      </td>
                      <td>{minutes(row.avg_review_minutes)}</td>
                      <td>{integer.format(row.sales)}</td>
                      <td>{formatCents(row.sold_cents)}</td>
                      <td>
                        {formatCents(row.received_cents)}
                        <small>Saldo {formatCents(row.credmais_share_cents)}</small>
                      </td>
                      <td>{formatCents(row.open_cents)}</td>
                      <td>
                        {formatCents(row.overdue_cents)}
                        <small>{percent(row.overdue_cents, row.open_cents)}</small>
                      </td>
                      <td>{formatCents(row.payout_pending_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </AdminTable>
            )}
            <AdminPagination page={page} count={filtered.length} pageSize={20} href={pageHref} label="Páginas de lojas" />
          </AdminPanel>
        )}

        <AdminPanel
          title="Como ler estes números"
          description="A taxa de aprovação considera aprovadas ÷ (aprovadas + recusadas). O valor recebido é diferente do saldo bancário e não representa lucro. Uma venda pode ocorrer após uma aprovação do período anterior."
        >
          <p className="a2-muted">
            Os totais de recebimento incluem entradas e parcelas pagas no período. O saldo de caixa subtrai as antecipações geradas às
            lojas.
          </p>
        </AdminPanel>
      </div>
    </AdminScreen>
  );
}
