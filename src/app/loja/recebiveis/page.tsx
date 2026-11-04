import Link from "next/link";
import { AlertTriangle, CalendarClock, Download, Wallet } from "lucide-react";
import { ErrorNote, Metric } from "@/components/ui";
import { MonthBars } from "@/components/month-bars";
import { requireStoreCan } from "@/lib/store/context";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

type Row = { month: string; late: boolean; cents: number; items: number };
const monthLabel = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}T12:00:00Z`));

/** What the store receives month by month if customers pay (net of the CredMaisPay commission). */
export default async function StoreReceivablesPage() {
  const { client, storeId } = await requireStoreCan("financeiro");
  const [{ data, error }, { data: paid }, { data: benchData }] = await Promise.all([
    client.rpc("store_benchmarks"),
    client.rpc("store_receivables_calendar"),
    client.rpc("payout_summary", { p_store_id: storeId }),
  ]).then(([bench, calendar, payouts]) => [calendar, payouts, bench] as const);
  const bench = benchData as { receivable_30: number; receivable_60: number; receivable_90: number } | null;
  const rows = ((data ?? []) as Row[]).map((row) => ({ ...row, cents: Number(row.cents), items: Number(row.items) }));
  const late = rows.filter((row) => row.late).reduce((sum, row) => sum + row.cents, 0);
  const lateItems = rows.filter((row) => row.late).reduce((sum, row) => sum + row.items, 0);
  const upcoming = rows.filter((row) => !row.late);
  const upcomingTotal = upcoming.reduce((sum, row) => sum + row.cents, 0);
  const received = ((paid ?? []) as { status: string; amount_cents: number }[]).filter((row) => row.status === "completed").reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const months = [...new Set(upcoming.map((row) => row.month))].slice(0, 24);
  const monthCents = (month: string) => upcoming.filter((row) => row.month === month).reduce((sum, row) => sum + row.cents, 0);
  const thisMonth = todayInBrazil().slice(0, 7);
  const shortMonth = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${month}T12:00:00Z`)).replace(".", "");
  const max = Math.max(1, ...months.map((month) => upcoming.filter((row) => row.month === month).reduce((sum, row) => sum + row.cents, 0)));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Financeiro</p><h1>Quanto vou receber</h1><p>Quanto a loja recebe em cada mês se os clientes pagarem em dia. Já descontada a comissão da CredMaisPay.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/loja/repasses">Ver repasses</Link><details><summary className="button-secondary cursor-pointer">Baixar para o contador</summary><div className="inline-actions mt-2"><a className="button-secondary" href="/loja/repasses/ofx">Repasses em OFX</a><a className="button-secondary" href="/loja/recebiveis/exportar"><Download size={14} /> Exportar CSV</a></div></details></div></div>
    {error && <ErrorNote>Não foi possível calcular os recebíveis.</ErrorNote>}
    <section className="metric-grid" aria-label="Resumo">
      <Metric label="Previsto (se os clientes pagarem)" value={formatCents(upcomingTotal)} note={`${upcoming.reduce((sum, row) => sum + row.items, 0)} parcela(s) a vencer`} icon={<CalendarClock size={16} />} />
      <Metric label="Em atraso" value={formatCents(late)} note={`${lateItems} parcela(s) · a CredMaisPay está cobrando`} icon={<AlertTriangle size={16} />} accent={late > 0} href={late > 0 ? "/loja/clientes?filtro=atraso" : undefined} />
      <Metric label="Já repassado" value={formatCents(received)} note="repasses concluídos" icon={<Wallet size={16} />} href="/loja/repasses?status=concluidos" />
    </section>
    {bench && <p className="status-explainer mb-3">Previsão de caixa (se os clientes pagarem em dia): até o fim deste mês <strong>{formatCents(Number(bench.receivable_30))}</strong> · em 2 meses <strong>{formatCents(Number(bench.receivable_60))}</strong> · em 3 meses <strong>{formatCents(Number(bench.receivable_90))}</strong>.</p>}
    {months.length > 0 && <section className="panel mb-3 p-4"><MonthBars title="Próximos 12 meses" caption="Quanto entra em cada mês se os clientes pagarem em dia" points={months.slice(0, 12).map((month) => ({ key: month, label: shortMonth(month), value: monthCents(month), display: formatCents(monthCents(month)) }))} /></section>}
    <section className="panel">
      <div className="panel-header"><div><h2>Mês a mês</h2><p>Parcelas a vencer, entradas pendentes e acordos ativos</p></div></div>
      {months.length === 0 ? <div className="empty-state"><p>Nenhum valor a receber. A previsão aparece depois da primeira venda concluída no crediário.</p><Link className="button-secondary mt-3" href="/loja/solicitacoes/nova">Nova solicitação</Link></div> : <ul className="receivable-list">{months.map((month) => {
        const cents = upcoming.filter((row) => row.month === month).reduce((sum, row) => sum + row.cents, 0);
        const items = upcoming.filter((row) => row.month === month).reduce((sum, row) => sum + row.items, 0);
        return <li key={month} className={month.slice(0, 7) === thisMonth ? "is-current-month" : undefined}>
          <span className="receivable-month">{monthLabel(month)}{month.slice(0, 7) === thisMonth && <small> · este mês</small>}</span>
          <span className="receivable-bar"><span style={{ width: `${Math.max(4, Math.round(cents / max * 100))}%` }} /></span>
          <span className="receivable-value"><strong>{formatCents(cents)}</strong><small>{items} parcela(s)</small></span>
        </li>;
      })}</ul>}
    </section>
    <p className="page-footnote">Estimativa: o valor só vira repasse quando o cliente paga. Parcelas em atraso entram quando forem pagas ou renegociadas.</p>
  </div>;
}
