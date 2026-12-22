import Link from "next/link";
import { AdminMetric } from "@/components/operator/admin-ui";
import { Icon } from "@/components/op/icon";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadAdvanceQueue } from "@/lib/operator/payouts";
import { receivableTotals, type ReceivableSummaryRow } from "@/lib/operator/receivables";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;
const day = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "America/Sao_Paulo" })
    .format(new Date(`${iso}T12:00:00-03:00`))
    .replace(".", "");
const isoDay = (base: string, offset: number) => {
  const date = new Date(`${base}T12:00:00-03:00`);
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
};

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

export default async function OperatorFinancePage(
  { searchParams }: { searchParams: Promise<{ periodo?: string }> } = { searchParams: Promise.resolve({}) },
) {
  const { client, membership, user } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const params = await searchParams;
  const days = params.periodo === "30" ? 30 : 7;
  const today = todayInBrazil();
  const periodEnd = todayInBrazil(days);
  const monthStart = `${today.slice(0, 8)}01`;
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" }).format(
    new Date(`${today.slice(0, 7)}-15T12:00:00-03:00`),
  );
  const [paidResult, dueResult, payoutResult, reviewResult, treasuryResult, monthlyFeesResult, completedTransfers, advanceQueue] =
    await Promise.all([
      client.rpc("operator_receivables_summary", { p_from: monthStart, p_to: today }),
      client.rpc("operator_receivables_summary", { p_to: periodEnd }),
      client.rpc("payout_status_summary"),
      user
        ? client
            .from("reconciliation_reviews")
            .select("kind,ref")
            .eq("reviewed_by", user.id)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      client.rpc("operator_treasury_summary", { p_month: `${today.slice(0, 7)}-01` }),
      readAllRows<{ amount_cents: number; status: string }>((from, to) =>
        client
          .from("store_fees")
          .select("amount_cents,status")
          .eq("reference_month", `${today.slice(0, 7)}-01`)
          .order("id")
          .range(from, to),
      ),
      readAllRows<{ amount_cents: number }>((from, to) =>
        client
          .from("store_payouts")
          .select("amount_cents")
          .eq("source", "advance")
          .eq("status", "completed")
          .gte("completed_at", `${monthStart}T00:00:00-03:00`)
          .lte("completed_at", `${today}T23:59:59.999-03:00`)
          .order("id")
          .range(from, to),
      ),
      loadAdvanceQueue(client, 1),
    ]);
  const summary = (result: { data: unknown; error: unknown }) =>
    result.error || !Array.isArray(result.data) ? null : receivableTotals(result.data as ReceivableSummaryRow[]).network;
  const paid = summary(paidResult);
  const due = summary(dueResult);
  const payoutRows = payoutResult.error ? null : (payoutResult.data as { status: string; item_count: number; amount_cents: number }[]);
  const byStatus = new Map((payoutRows ?? []).map((row) => [row.status, row]));
  const toStores = payoutRows
    ? ["awaiting_approval", "pending", "processing"].reduce((sum, key) => sum + Number(byStatus.get(key)?.amount_cents ?? 0), 0)
    : null;
  const completed =
    completedTransfers.error || completedTransfers.truncated
      ? null
      : completedTransfers.data.reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const treasury =
    treasuryResult.error || !treasuryResult.data
      ? null
      : (treasuryResult.data as { fees_cents?: number; expenses_paid_cents?: number; expenses_planned_cents?: number });
  const monthlyFees =
    monthlyFeesResult.error || monthlyFeesResult.truncated
      ? null
      : monthlyFeesResult.data.filter((row) => row.status === "paid").reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const balance =
    paid && treasury && monthlyFees != null && completed != null && treasury.fees_cents != null && treasury.expenses_paid_cents != null
      ? paid.pagos.cents + monthlyFees - completed - Number(treasury.fees_cents) - Number(treasury.expenses_paid_cents)
      : null;
  const daily = await Promise.all(
    Array.from({ length: days }, (_, index) => {
      const date = isoDay(today, index);
      return client
        .rpc("operator_receivables_summary", { p_store_id: null, p_from: date, p_to: date })
        .then((result) => ({
          date,
          cents:
            result.error || !Array.isArray(result.data)
              ? null
              : Number(
                  (result.data as { view: string; amount_cents: number }[])
                    .filter((row) => row.view === "proximos")
                    .reduce((sum, row) => sum + Number(row.amount_cents), 0),
                ),
        }));
    }),
  );
  const maxDaily = Math.max(1, ...daily.map((item) => item.cents ?? 0));
  const lastReview = reviewResult?.error ? null : reviewResult?.data;
  return (
    <>
      <style>{`.bar-chart{display:grid;grid-template-columns:repeat(${days},minmax(0,1fr));align-items:end;gap:8px;height:170px}.bar-col{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:4px}.bar-col .bar{width:100%;max-width:30px;border-radius:4px 4px 0 0;background:var(--blue)}.bar-col .bar-value{font-size:11px}.money-line{display:flex;justify-content:space-between;gap:12px}.positive{color:var(--green)}.negative{color:var(--red)}`}</style>
      <div className="screen-head">
        <div className="titles">
          <h1>Visão geral do dinheiro</h1>
          <p className="lede">Quanto entrou, quanto vai entrar e quanto você deve às lojas — sem precisar abrir cinco telas.</p>
        </div>
        <div className="head-actions">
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
        </div>
      </div>
      <div className="metrics">
        <Link href={`/operador/financeiro/recebimentos?ver=pagos&de=${monthStart}&ate=${today}`}>
          <AdminMetric
            label={`Recebido em ${monthLabel}`}
            value={paid ? formatCents(paid.pagos.cents) : "Indisponível"}
            hint={paid ? count(paid.pagos.count, "parcela paga", "parcelas pagas") : "Resumo indisponível"}
          />
        </Link>
        <Link href={`/operador/financeiro/recebimentos?de=${today}&ate=${periodEnd}`}>
          <AdminMetric
            label={`Vai entrar nos próximos ${days} dias`}
            value={due ? formatCents(due.proximos.cents) : "Indisponível"}
            hint={due ? count(due.proximos.count, "parcela a vencer", "parcelas a vencer") : "Resumo indisponível"}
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
      </div>
      <div className="grid-main-side">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="card card-pad">
            <div className="toolbar">
              <div>
                <h2 className="section-title">Projeção de entrada</h2>
                <div className="section-sub">Parcelas que vencem no período, pelo histórico de pagamento</div>
              </div>
              <nav className="tabs">
                <Link className={`tab${days === 7 ? " active" : ""}`} href="/operador/financeiro">
                  Próximos 7 dias
                </Link>
                <Link className={`tab${days === 30 ? " active" : ""}`} href="/operador/financeiro?periodo=30">
                  Próximos 30 dias
                </Link>
              </nav>
            </div>
            <div className="bar-chart" style={{ marginTop: 14 }}>
              {daily.map((item) => (
                <div className="bar-col" key={item.date}>
                  <div className="bar-value" title={item.cents == null ? "Valor indisponível" : formatCents(item.cents)}>
                    {days === 30 || item.cents === 0 ? null : item.cents == null ? "—" : formatCents(item.cents)}
                  </div>
                  <div className="bar" style={{ height: `${Math.max(3, Math.round(((item.cents ?? 0) / maxDaily) * 100))}px` }} />
                  <span>{day(item.date)}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="toolbar">
              <h2 className="section-title" style={{ flex: 1 }}>
                Próximos pagamentos às lojas
              </h2>
              <Link className="btn btn-sm" href="/operador/repasses?filtro=pendentes">
                Ver antecipações
              </Link>
            </div>
            <div className="mini-list">
              {advanceQueue.rows.length ? (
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
                  <h3>Nenhum pagamento pendente</h3>
                  <p>As próximas antecipações aprovadas aparecem aqui.</p>
                </div>
              )}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="card card-pad">
            <h2 className="section-title">Saldo de {monthLabel}, explicado</h2>
            <div className="section-sub">De onde veio e para onde foi o dinheiro do mês</div>
            <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10, fontSize: 13.5 }}>
              <div className="money-line">
                <span className="muted">+ Parcelas recebidas</span>
                <b className="positive">{paid ? formatCents(paid.pagos.cents) : "—"}</b>
              </div>
              <div className="money-line">
                <span className="muted">+ Mensalidades das lojas</span>
                <b className="positive">{monthlyFees == null ? "—" : formatCents(monthlyFees)}</b>
              </div>
              <div className="money-line">
                <span className="muted">− Antecipações pagas às lojas</span>
                <b className="negative">{completed == null ? "—" : `−${formatCents(completed)}`}</b>
              </div>
              <div className="money-line">
                <span className="muted">− Taxas do Asaas</span>
                <b className="negative">{treasury?.fees_cents == null ? "—" : `−${formatCents(Number(treasury.fees_cents))}`}</b>
              </div>
              <div className="money-line">
                <span className="muted">− Despesas do mês</span>
                <b className="negative">
                  {treasury?.expenses_paid_cents == null ? "—" : `−${formatCents(Number(treasury.expenses_paid_cents))}`}
                </b>
              </div>
              <div className="money-line" style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                <b>Saldo do mês</b>
                <b>{balance == null ? "—" : formatCents(balance)}</b>
              </div>
            </div>
          </div>
          <div className="card card-pad">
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
          </div>
        </div>
      </div>
      <Link className="sr-only" href="/operador/repasses?filtro=falhas#historico">
        Histórico de falhas
      </Link>
    </>
  );
}
