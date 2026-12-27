import { financeComposition, forecastSeries, forecastWindow } from "@/lib/operator/finance-view";
import "./operator-finance.css";
import Link from "next/link";
import { AdminBar, AdminHeading, AdminMetric, AdminMetrics, AdminPanel } from "@/components/operator/admin-ui";
import { Icon } from "@/components/op/icon";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadAdvanceQueue } from "@/lib/operator/payouts";
import { receivableTotals, type ReceivableSummaryRow } from "@/lib/operator/receivables";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;
type PaidInstallment = { amount_cents: number; paid_amount_cents: number | null };
type PaidEntry = { entry_cents: number };
async function readAllRows<Row>(page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: unknown }>) {
  const rows: Row[] = [];
  try {
    for (let from = 0; from < 20_000; from += 1000) {
      const result = await page(from, from + 999);
      if (result.error) return { data: rows, error: result.error, truncated: false };
      rows.push(...(result.data ?? []));
      if ((result.data ?? []).length < 1000) return { data: rows, error: null, truncated: false };
    }
    return { data: rows, error: null, truncated: true };
  } catch (error) {
    return { data: rows, error, truncated: false };
  }
}

type OperatorClient = Awaited<ReturnType<typeof requireOperator>>["client"];
type FinanceSnapshot = {
  today: string;
  days: number;
  paidRows: ReceivableSummaryRow[] | null;
  dueRows: ReceivableSummaryRow[] | null;
  forecastRows: { due_on: string; installment_count: number; amount_cents: number }[] | null;
  payoutRows: { status: string; item_count: number; amount_cents: number }[] | null;
  lastReview: { kind: string; ref: string } | null;
  treasury: { fees_cents?: number; expenses_paid_cents?: number; expenses_planned_cents?: number } | null;
  monthlyFeesCents: number | null;
  completedTransfersCents: number | null;
  advanceQueue: { rows: { id: string; store_name: string | null; amount_cents: number }[]; error: boolean };
  installmentsCents: number | null;
  agreementsCents: number | null;
  entriesCents: number | null;
};

async function loadNextFinanceSnapshot(client: OperatorClient, userId: string | undefined, today: string, days: number, monthStart: string, period: { from: string; to: string }): Promise<FinanceSnapshot> {
  const [paidResult, dueResult, forecastResult, payoutResult, reviewResult, treasuryResult, monthlyFeesResult, completedTransfers, advanceQueue, composition] = await Promise.all([
    client.rpc("operator_receivables_summary", { p_from: monthStart, p_to: today }),
    client.rpc("operator_receivables_summary", { p_to: today }),
    client.rpc("operator_receivable_calendar", { p_from: period.from, p_to: period.to }),
    client.rpc("payout_status_summary"),
    userId
      ? client.from("reconciliation_reviews").select("kind,ref").eq("reviewed_by", userId).order("created_at", { ascending: false }).limit(1).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    client.rpc("operator_treasury_summary", { p_month: `${today.slice(0, 7)}-01` }),
    readAllRows<{ amount_cents: number; status: string }>((from, to) => client.from("store_fees").select("amount_cents,status").eq("reference_month", `${today.slice(0, 7)}-01`).order("id").range(from, to)),
    readAllRows<{ amount_cents: number }>((from, to) => client.from("store_payouts").select("amount_cents").eq("source", "advance").eq("status", "completed").gte("completed_at", `${monthStart}T00:00:00-03:00`).lte("completed_at", `${today}T23:59:59.999-03:00`).order("id").range(from, to)),
    loadAdvanceQueue(client, 1),
    readFinanceComposition(client, monthStart, today),
  ]);
  const sum = (result: Awaited<ReturnType<typeof readAllRows<{ amount_cents: number; status: string }>>>, filter?: (row: { amount_cents: number; status: string }) => boolean) =>
    result.error || result.truncated ? null : result.data.filter(filter ?? (() => true)).reduce((total, row) => total + Number(row.amount_cents), 0);
  return {
    today, days,
    paidRows: paidResult.error || !Array.isArray(paidResult.data) ? null : paidResult.data as ReceivableSummaryRow[],
    dueRows: dueResult.error || !Array.isArray(dueResult.data) ? null : dueResult.data as ReceivableSummaryRow[],
    forecastRows: forecastResult.error || !Array.isArray(forecastResult.data) ? null : forecastResult.data as FinanceSnapshot["forecastRows"],
    payoutRows: payoutResult.error || !Array.isArray(payoutResult.data) ? null : payoutResult.data as FinanceSnapshot["payoutRows"],
    lastReview: reviewResult?.error ? null : reviewResult?.data ?? null,
    treasury: treasuryResult.error || !treasuryResult.data ? null : treasuryResult.data as FinanceSnapshot["treasury"],
    monthlyFeesCents: sum(monthlyFeesResult, row => row.status === "paid"),
    completedTransfersCents: completedTransfers.error || completedTransfers.truncated ? null : completedTransfers.data.reduce((total, row) => total + Number(row.amount_cents), 0),
    advanceQueue: { rows: advanceQueue.rows.slice(0, 3), error: Boolean(advanceQueue.error) },
    installmentsCents: composition.items[0].cents,
    agreementsCents: composition.items[1].cents,
    entriesCents: composition.items[2].cents,
  };
}

async function loadGoFinanceSnapshot(client: OperatorClient, backendURL: string, days: number): Promise<FinanceSnapshot | null> {
  try {
    const base = new URL(backendURL);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) return null;
    const { data: { session } } = await client.auth.getSession();
    if (!session?.access_token) return null;
    const target = new URL("/api/operador/financeiro/resumo", base);
    target.searchParams.set("periodo", String(days));
    const result = await fetch(target, { headers: { authorization: `Bearer ${session.access_token}` }, cache: "no-store", redirect: "manual" });
    if (!result.ok) return null;
    const value = await result.json() as FinanceSnapshot;
    const safeMoney = (item: unknown) => item === null || (typeof item === "number" && Number.isSafeInteger(item) && item >= 0);
    const rowsOrNull = (item: unknown): item is unknown[] | null => item === null || Array.isArray(item);
    if (!value || typeof value.today !== "string" || value.days !== days || !/^\d{4}-\d{2}-\d{2}$/.test(value.today)
      || !rowsOrNull(value.paidRows) || !rowsOrNull(value.dueRows) || !rowsOrNull(value.forecastRows) || !rowsOrNull(value.payoutRows)
      || !safeMoney(value.monthlyFeesCents) || !safeMoney(value.completedTransfersCents) || !safeMoney(value.installmentsCents)
      || !safeMoney(value.agreementsCents) || !safeMoney(value.entriesCents) || !value.advanceQueue
      || !Array.isArray(value.advanceQueue.rows) || typeof value.advanceQueue.error !== "boolean"
      || (value.lastReview !== null && (!value.lastReview || typeof value.lastReview.kind !== "string" || typeof value.lastReview.ref !== "string"))
      || (value.treasury !== null && (!value.treasury || typeof value.treasury !== "object"))) return null;
    return value;
  } catch {
    return null;
  }
}

function unavailableFinanceSnapshot(today: string, days: number): FinanceSnapshot {
  return { today, days, paidRows: null, dueRows: null, forecastRows: null, payoutRows: null, lastReview: null, treasury: null,
    monthlyFeesCents: null, completedTransfersCents: null, advanceQueue: { rows: [], error: true }, installmentsCents: null, agreementsCents: null, entriesCents: null };
}

async function readFinanceComposition(client: OperatorClient, from: string, to: string) {
  const start = `${from}T00:00:00-03:00`;
  const end = `${to}T23:59:59.999-03:00`;
  const [installments, agreements, entries] = await Promise.all([
    readAllRows<PaidInstallment>((pageFrom, pageTo) =>
      client
        .from("installments")
        .select("amount_cents,paid_amount_cents")
        .eq("status", "paid")
        .is("agreement_id", null)
        .gte("paid_at", start)
        .lte("paid_at", end)
        .order("id")
        .range(pageFrom, pageTo),
    ),
    readAllRows<PaidInstallment>((pageFrom, pageTo) =>
      client
        .from("agreement_installments")
        .select("amount_cents,paid_amount_cents")
        .eq("status", "paid")
        .eq("is_entry", false)
        .gte("paid_at", start)
        .lte("paid_at", end)
        .order("id")
        .range(pageFrom, pageTo),
    ),
    readAllRows<PaidEntry>((pageFrom, pageTo) =>
      client
        .from("sales")
        .select("entry_cents")
        .eq("entry_status", "paid")
        .gte("entry_paid_at", start)
        .lte("entry_paid_at", end)
        .order("id")
        .range(pageFrom, pageTo),
    ),
  ]);
  const sumPaid = (result: Awaited<ReturnType<typeof readAllRows<PaidInstallment>>>) =>
    result.error || result.truncated
      ? null
      : result.data.reduce((total, row) => total + Number(row.paid_amount_cents ?? row.amount_cents), 0);
  return financeComposition({
    installmentsCents: sumPaid(installments),
    agreementsCents: sumPaid(agreements),
    entriesCents: entries.error || entries.truncated ? null : entries.data.reduce((total, row) => total + Number(row.entry_cents), 0),
  });
}

export default async function OperatorFinancePage(
  { searchParams }: { searchParams: Promise<{ periodo?: string }> },
) {
  const { client, membership, user } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const params = await searchParams;
  const days = params.periodo === "30" ? 30 : 7;
  const localToday = todayInBrazil();
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  const snapshot = backendURL
    ? await loadGoFinanceSnapshot(client, backendURL, days) ?? unavailableFinanceSnapshot(localToday, days)
    : await loadNextFinanceSnapshot(client, user?.id, localToday, days, `${localToday.slice(0, 8)}01`, forecastWindow(localToday, days));
  const today = snapshot.today;
  const period = forecastWindow(today, days);
  const periodEnd = period.to;
  const monthStart = `${today.slice(0, 8)}01`;
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" }).format(
    new Date(`${today.slice(0, 7)}-15T12:00:00-03:00`),
  );
  const paid = snapshot.paidRows ? receivableTotals(snapshot.paidRows).network : null;
  const due = snapshot.dueRows ? receivableTotals(snapshot.dueRows).network : null;
  const payoutRows = snapshot.payoutRows;
  const byStatus = new Map((payoutRows ?? []).map((row) => [row.status, row]));
  const toStores = payoutRows
    ? ["awaiting_approval", "pending", "processing"].reduce((sum, key) => sum + Number(byStatus.get(key)?.amount_cents ?? 0), 0)
    : null;
  const completed = snapshot.completedTransfersCents;
  const treasury = snapshot.treasury;
  const monthlyFees = snapshot.monthlyFeesCents;
  const balance =
    paid && treasury && monthlyFees != null && completed != null && treasury.fees_cents != null && treasury.expenses_paid_cents != null
      ? paid.pagos.cents + monthlyFees - completed - Number(treasury.fees_cents) - Number(treasury.expenses_paid_cents)
      : null;
  const forecast = snapshot.forecastRows ? forecastSeries({ data: snapshot.forecastRows, error: null }, period) : null;
  const lastReview = snapshot.lastReview;
  const advanceQueue = snapshot.advanceQueue;
  const composition = financeComposition({ installmentsCents: snapshot.installmentsCents, agreementsCents: snapshot.agreementsCents, entriesCents: snapshot.entriesCents });
  return (
    <>
      <AdminHeading
        title="Visão geral do dinheiro"
        description="Recebimentos de parcelas e acordos, vencimentos e antecipações às lojas."
        actions={
          <>
            <Link className="btn" href="/operador/financeiro/recebimentos">
              Recebimentos
            </Link>
            <Link className="btn btn-primary" href="/operador/repasses">
              Antecipações
            </Link>
            <details className="op-menu">
              <summary className="btn">
                Mais <Icon name="chevD" size={13} />
              </summary>
              <div className="menu">
                <Link href="/operador/tesouraria">Tesouraria</Link>
                <Link href="/operador/movimentacoes">Movimentações</Link>
              </div>
            </details>
          </>
        }
      />
      <AdminMetrics>
        <Link href={`/operador/financeiro/recebimentos?ver=pagos&de=${monthStart}&ate=${today}`}>
          <AdminMetric
            label={`Parcelas recebidas em ${monthLabel}`}
            value={paid ? formatCents(paid.pagos.cents) : "Indisponível"}
            hint={paid ? count(paid.pagos.count, "parcela paga", "parcelas pagas") : "Resumo indisponível"}
          />
        </Link>
        <Link href={`/operador/financeiro/recebimentos?de=${today}&ate=${periodEnd}`}>
          <AdminMetric
            label={`Previsto para os próximos ${days} dias`}
            value={forecast ? formatCents(forecast.cents) : "Indisponível"}
            hint={forecast ? count(forecast.count, "parcela a vencer", "parcelas a vencer") : "Resumo indisponível"}
          />
        </Link>
        <Link href="/operador/financeiro/recebimentos?ver=atrasados">
          <AdminMetric
            label="Em atraso hoje"
            value={due ? formatCents(due.atrasados.cents) : "Indisponível"}
            hint={due ? count(due.atrasados.count, "parcela vencida", "parcelas vencidas") : "Resumo indisponível"}
          />
        </Link>
        <Link href="/operador/repasses#a-aprovar">
          <AdminMetric
            label="A pagar às lojas"
            value={toStores == null ? "Indisponível" : formatCents(toStores)}
            hint={
              payoutRows
                ? count(
                    Number(byStatus.get("awaiting_approval")?.item_count ?? 0),
                    "antecipação aguardando aprovação",
                    "antecipações aguardando aprovação",
                  )
                : "Resumo indisponível"
            }
          />
        </Link>
      </AdminMetrics>
      <div className="grid-main-side">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <AdminPanel className="is-pad">
            <AdminBar>
              <div>
                <h2 className="section-title">Projeção de entrada</h2>
                <div className="section-sub">Parcelas e acordos em aberto com vencimento no período</div>
              </div>
              <nav className="tabs">
                <Link className={`tab${days === 7 ? " active" : ""}`} href="/operador/financeiro">
                  Próximos 7 dias
                </Link>
                <Link className={`tab${days === 30 ? " active" : ""}`} href="/operador/financeiro?periodo=30">
                  Próximos 30 dias
                </Link>
              </nav>
            </AdminBar>
            {forecast ? (
              <div className="finance-calendar" role="list" aria-label="Previsão diária de recebimentos">
                {forecast.daily.map(({ key, count: items, cents }) => (
                  <div key={key} role="listitem" className="finance-day">
                    <Link
                      className="finance-day-link"
                      href={`/operador/financeiro/recebimentos?ver=proximos&de=${key}&ate=${key}`}
                      aria-label={`${formatDay(key)} · ${count(items, "parcela", "parcelas")} · ${formatCents(cents)}`}
                      title={`${formatDay(key)} · ${formatCents(cents)}`}
                    >
                      <span className="finance-amount">{days === 7 && cents > 0 ? formatCents(cents) : null}</span>
                      <span
                        className="finance-bar"
                        style={{ height: cents === 0 ? 0 : Math.max(3, Math.round((cents / forecast.peak) * 100)) }}
                      />
                      <span>{days === 7 ? key.slice(8) + "/" + key.slice(5, 7) : key.slice(-2)}</span>
                    </Link>
                  </div>
                ))}
              </div>
            ) : (
              <p role="alert">
                Previsão indisponível. <Link href={`/operador/financeiro?periodo=${days}`}>Tentar novamente</Link>
              </p>
            )}
          </AdminPanel>
          <AdminPanel className="is-flush">
            <AdminBar>
              <h2 className="section-title" style={{ flex: 1 }}>
                Antecipações para aprovar
              </h2>
              <Link className="btn btn-sm" href="/operador/repasses?filtro=pendentes">
                Ver antecipações
              </Link>
            </AdminBar>
            <div className="mini-list">
              {advanceQueue.error ? (
                <div className="empty" role="alert">
                  <h3>Não foi possível consultar as antecipações</h3>
                  <Link className="btn btn-sm" href="/operador/repasses#a-aprovar">
                    Consultar novamente
                  </Link>
                </div>
              ) : advanceQueue.rows.length ? (
                advanceQueue.rows.slice(0, 3).map((row) => (
                  <div className="mini-row" key={row.id}>
                    <span style={{ flex: 1 }}>
                      <b>{row.store_name ?? "Loja"}</b>
                      <span className="muted"> · antecipação pedida</span>
                    </span>
                    <b>{formatCents(Number(row.amount_cents))}</b>
                    {canFinance && (
                      <Link className="btn btn-sm btn-green" href={`/operador/repasses?confirmar=${row.id}`}>
                        Revisar e aprovar
                      </Link>
                    )}
                  </div>
                ))
              ) : (
                <div className="empty">
                  <h3>Nenhuma antecipação aguardando aprovação</h3>
                  <p>Novos pedidos aparecerão aqui.</p>
                </div>
              )}
            </div>
          </AdminPanel>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <AdminPanel className="is-pad">
            <h2 className="section-title">Resumo de {monthLabel}</h2>
            <div className="section-sub">Parcelas e acordos pagos, sem as entradas das vendas.</div>
            <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10, fontSize: 13.5 }}>
              <div className="finance-money-line">
                <span className="muted">+ Parcelas recebidas</span>
                <b className="finance-positive">{paid ? formatCents(paid.pagos.cents) : "—"}</b>
              </div>
              <div className="finance-money-line">
                <span className="muted">+ Mensalidades das lojas</span>
                <b className="finance-positive">{monthlyFees == null ? "—" : formatCents(monthlyFees)}</b>
              </div>
              <div className="finance-money-line">
                <span className="muted">− Antecipações pagas às lojas</span>
                <b className="finance-negative">{completed == null ? "—" : `−${formatCents(completed)}`}</b>
              </div>
              <div className="finance-money-line">
                <span className="muted">− Taxas do Asaas</span>
                <b className="finance-negative">{treasury?.fees_cents == null ? "—" : `−${formatCents(Number(treasury.fees_cents))}`}</b>
              </div>
              <div className="finance-money-line">
                <span className="muted">− Despesas do mês</span>
                <b className="finance-negative">
                  {treasury?.expenses_paid_cents == null ? "—" : `−${formatCents(Number(treasury.expenses_paid_cents))}`}
                </b>
              </div>
              <div className="finance-money-line" style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                <b>Resultado dos itens acima</b>
                <b>{balance == null ? "—" : formatCents(balance)}</b>
              </div>
              <p className="section-sub" style={{ marginTop: 14 }}>
                Composição dos recebimentos pagos nesta visão:{" "}
                {composition.items
                  .map((item) => `${item.label}: ${item.cents == null ? "Indisponível" : formatCents(item.cents)}`)
                  .join(" + ")}{" "}
                = {composition.total == null ? "Indisponível" : formatCents(composition.total)}. Mensalidades, antecipações, taxas e
                despesas ficam fora desta composição.
              </p>
            </div>
          </AdminPanel>
          <AdminPanel className="is-pad">
            <h2 className="section-title">Mais rotinas financeiras</h2>
            <div className="link-list" style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
              <Link href="/operador/conciliacao">Conciliação</Link>
              {lastReview?.ref && (
                <Link
                  href={`/operador/conciliacao?historico=1&tipo=${encodeURIComponent(lastReview.kind)}&ref=${encodeURIComponent(lastReview.ref)}`}
                >
                  Retomar última conferência
                </Link>
              )}
              <Link href="/operador/fechamento">Fechamento do mês</Link>
              <Link href="/operador/mensalidades">Mensalidades</Link>
            </div>
          </AdminPanel>
        </div>
      </div>
      <Link className="sr-only" href="/operador/repasses?filtro=falhas#historico">
        Histórico de falhas
      </Link>
    </>
  );
}
