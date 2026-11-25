import "./tv.css";
import { AutoRefresh } from "@/components/auto-refresh";
import { requireStoreCan } from "@/lib/store/context";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { loadApprovalValidity } from "@/lib/queries/applications";
import { TvClock, TvUpdateStatus } from "./tv-clock";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";

/** Store TV panel: sales of the day and month, analysis queue, approvals waiting and the month goal (refreshes every minute). */
export default async function StoreTvPage() {
  const { client, storeName, storeId } = await requireStoreCan("propostas_ler");
  const today = todayInBrazil();
  const since = new Date(`${today}T00:00:00-03:00`).toISOString();
  const monthSince = new Date(`${today.slice(0, 7)}-01T00:00:00-03:00`).toISOString();
  const [sales, monthSales, waiting, approved, insights] = await Promise.all([
    client.rpc("sales_since_summary", { p_since: since, p_store_id: null }).maybeSingle<{ sale_count: number; amount_cents: number }>(),
    client.rpc("sales_since_summary", { p_since: monthSince, p_store_id: null }).maybeSingle<{ sale_count: number; amount_cents: number }>(),
    client.from("applications").select("id", { count: "exact", head: true }).in("status", ["submitted", "in_review"]),
    client.from("applications").select("id", { count: "exact" }).eq("status", "approved").order("id").limit(500),
    client.rpc("store_insights", { p_days: 30 }),
  ]);
  // Approvals past their validity stay "approved" in the database but can no longer be completed.
  const approvedRows = approved.data ?? [];
  const validUntil = await loadApprovalValidity(client, approvedRows.map((row) => row.id));
  const approvedCount = approvedRows.filter((row) => {
    const deadline = validUntil.get(row.id);
    return deadline !== undefined && deadline >= today;
  }).length;
  const capped = approved.count == null ? approvedRows.length === 500 : approved.count > approvedRows.length;
  const approvalIncomplete = capped || validUntil.size !== approvedRows.length;
  const reportComplete = !sales.error && !monthSales.error && !waiting.error && !approved.error && !insights.error && !approvalIncomplete;
  const observedAt = reportComplete ? new Date().toISOString() : null;
  const goal = ((insights.data as { goals?: { user_id: string | null; target_cents: number; done_cents: number }[] } | null)?.goals ?? []).find((item) => item.user_id === null);
  const goalPercent = goal && Number(goal.target_cents) > 0 ? Math.min(999, Math.round(Number(goal.done_cents) / Number(goal.target_cents) * 100)) : null;
  const tiles = [
    { label: "Vendido hoje", value: sales.error ? "—" : formatCents(Number(sales.data?.amount_cents ?? 0)), note: sales.error ? "Consulta indisponível" : `${Number(sales.data?.sale_count ?? 0)} venda(s) hoje`, main: true },
    { label: "Vendido no mês", value: monthSales.error ? "—" : formatCents(Number(monthSales.data?.amount_cents ?? 0)), note: monthSales.error ? "Consulta indisponível" : `${Number(monthSales.data?.sale_count ?? 0)} venda(s) no mês` },
    { label: "Em análise", value: "—", count: waiting.error ? null : waiting.count, note: waiting.error ? "Consulta indisponível" : "Solicitações na fila da CredMaisPay" },
    { label: "Aprovadas para concluir", value: "—", count: approved.error ? null : approvedCount, note: approved.error ? "Consulta indisponível" : approvalIncomplete ? "Contagem parcial. Só aprovações com validade confirmada." : "Confira a validade antes de chamar o cliente." },
    ...(goalPercent !== null ? [{ label: "Meta do mês", value: `${goalPercent}%`, note: `${formatCents(Number(goal!.done_cents))} de ${formatCents(Number(goal!.target_cents))}`, bar: Math.min(100, goalPercent) }] : []),
  ];
  return <div className="ls-tv">
    <AutoRefresh seconds={60} />
    <header className="ls-tv-head om-rise">
      <div><h1>{storeName}</h1><TvUpdateStatus key={storeId} observedAt={observedAt} /></div>
      <TvClock />
    </header>
    {!reportComplete && <ErrorNote retry>Alguns dados do balcão não puderam ser confirmados. Confira as indicações de cada cartão.</ErrorNote>}
    <div className="ls-tv-grid om-stagger">{tiles.map((tile) => <article key={tile.label} className={`ls-tv-tile${tile.main ? " is-main" : ""}`}>
      <span>{tile.label}</span><strong>{"count" in tile && typeof tile.count === "number" ? <CountUp value={tile.count} /> : tile.value}</strong>
      {tile.bar !== undefined && <div className="ls-tv-bar" role="presentation"><i className="om-grow" style={{ width: `${tile.bar}%` }} /></div>}
      <small>{tile.note}</small>
    </article>)}</div>
  </div>;
}
