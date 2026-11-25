import "./tv.css";
import { AutoRefresh } from "@/components/auto-refresh";
import { requireStore } from "@/lib/store/context";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { loadApprovalValidity } from "@/lib/queries/applications";
import { TvClock } from "./tv-clock";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";

/** Store TV panel: sales of the day and month, analysis queue, approvals waiting and the month goal (refreshes every minute). */
export default async function StoreTvPage() {
  const { client, storeName } = await requireStore();
  const today = todayInBrazil();
  const since = new Date(`${today}T00:00:00-03:00`).toISOString();
  const monthSince = new Date(`${today.slice(0, 7)}-01T00:00:00-03:00`).toISOString();
  const [sales, monthSales, waiting, approved, insights] = await Promise.all([
    client.rpc("sales_since_summary", { p_since: since, p_store_id: null }).maybeSingle<{ sale_count: number; amount_cents: number }>(),
    client.rpc("sales_since_summary", { p_since: monthSince, p_store_id: null }).maybeSingle<{ sale_count: number; amount_cents: number }>(),
    client.from("applications").select("id", { count: "exact", head: true }).in("status", ["submitted", "in_review"]),
    client.from("applications").select("id").eq("status", "approved").limit(500),
    client.rpc("store_insights", { p_days: 30 }),
  ]);
  // Approvals past their validity stay "approved" in the database but can no longer be completed.
  const validUntil = await loadApprovalValidity(client, (approved.data ?? []).map((row) => row.id));
  const approvedCount = (approved.data ?? []).filter((row) => (validUntil.get(row.id) ?? today) >= today).length;
  const goal = ((insights.data as { goals?: { user_id: string | null; target_cents: number; done_cents: number }[] } | null)?.goals ?? []).find((item) => item.user_id === null);
  const goalPercent = goal && Number(goal.target_cents) > 0 ? Math.min(999, Math.round(Number(goal.done_cents) / Number(goal.target_cents) * 100)) : null;
  const tiles = [
    { label: "Vendido hoje", value: sales.error ? "—" : formatCents(Number(sales.data?.amount_cents ?? 0)), note: sales.error ? "Consulta indisponível" : `${Number(sales.data?.sale_count ?? 0)} venda(s) hoje`, main: true },
    { label: "Vendido no mês", value: monthSales.error ? "—" : formatCents(Number(monthSales.data?.amount_cents ?? 0)), note: monthSales.error ? "Consulta indisponível" : `${Number(monthSales.data?.sale_count ?? 0)} venda(s) no mês` },
    { label: "Em análise", value: "—", count: waiting.count, note: waiting.error ? "Consulta indisponível" : "solicitações na fila da CredMaisPay" },
    { label: "Aprovadas para concluir", value: "—", count: approved.error ? null : approvedCount, note: approved.error ? "Consulta indisponível" : "o cliente pode fechar a compra" },
    ...(goalPercent !== null ? [{ label: "Meta do mês", value: `${goalPercent}%`, note: `${formatCents(Number(goal!.done_cents))} de ${formatCents(Number(goal!.target_cents))}`, bar: Math.min(100, goalPercent) }] : []),
  ];
  return <div className="ls-tv">
    <AutoRefresh seconds={60} />
    <header className="ls-tv-head om-rise"><div><h1>{storeName}</h1><p><span className="om-live ls-tv-live" aria-hidden="true" />ao vivo · atualiza a cada minuto</p></div><TvClock /></header>
    {(sales.error || monthSales.error || waiting.error || approved.error || insights.error) && <ErrorNote retry>Alguns números do balcão estão temporariamente indisponíveis.</ErrorNote>}
    {approvedCount > 0 && <div className="om-ticker ls-tv-ticker" role="status"><div><span>{approvedCount} aprovação(ões) aguardando a conclusão da venda</span>{waiting.count !== null && <span>{waiting.count} solicitação(ões) em análise na CredMaisPay</span>}<span>Chame o cliente aprovado e conclua a venda antes da validade</span></div></div>}
    <div className="ls-tv-grid om-stagger">{tiles.map((tile) => <article key={tile.label} className={`ls-tv-tile${tile.main ? " is-main" : ""}`}>
      <span>{tile.label}</span><strong>{"count" in tile && typeof tile.count === "number" ? <CountUp value={tile.count} /> : tile.value}</strong>
      {tile.bar !== undefined && <div className="ls-tv-bar" role="presentation"><i className="om-grow" style={{ width: `${tile.bar}%` }} /></div>}
      <small>{tile.note}</small>
    </article>)}</div>
  </div>;
}
