import { AutoRefresh } from "@/components/auto-refresh";
import { requireStore } from "@/lib/store/context";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { loadApprovalValidity } from "@/lib/queries/applications";

/** Store TV panel: today's sales, approvals waiting and the month goal (refreshes every minute). */
export default async function StoreTvPage() {
  const { client, storeName } = await requireStore();
  const since = new Date(`${todayInBrazil()}T00:00:00-03:00`).toISOString();
  const [sales, waiting, approved, insights] = await Promise.all([
    client.from("sales").select("sale_amount_cents").gte("created_at", since).neq("status", "cancelled").limit(500),
    client.from("applications").select("id", { count: "exact", head: true }).in("status", ["submitted", "in_review"]),
    client.from("applications").select("id").eq("status", "approved").limit(500),
    client.rpc("store_insights", { p_days: 30 }),
  ]);
  // Approvals past their validity stay "approved" in the database but can no longer be completed.
  const validUntil = await loadApprovalValidity(client, (approved.data ?? []).map((row) => row.id));
  const approvedCount = (approved.data ?? []).filter((row) => (validUntil.get(row.id) ?? todayInBrazil()) >= todayInBrazil()).length;
  const todayCents = (sales.data ?? []).reduce((sum, row) => sum + Number(row.sale_amount_cents), 0);
  const goal = ((insights.data as { goals?: { user_id: string | null; target_cents: number; done_cents: number }[] } | null)?.goals ?? []).find((item) => item.user_id === null);
  const tiles = [
    { label: "Vendido hoje", value: formatCents(todayCents), tone: "is-good" },
    { label: "Vendas hoje", value: String((sales.data ?? []).length), tone: "" },
    { label: "Em análise", value: String(waiting.count ?? 0), tone: (waiting.count ?? 0) > 0 ? "is-warn" : "" },
    { label: "Aprovadas para concluir", value: String(approvedCount), tone: approvedCount > 0 ? "is-warn" : "" },
    ...(goal ? [{ label: "Meta do mês", value: `${Math.min(999, Math.round(Number(goal.done_cents) / Number(goal.target_cents) * 100))}%`, tone: "is-good" }] : []),
  ];
  return <div className="tv-panel">
    <AutoRefresh seconds={60} />
    <header><strong>{storeName} · agora</strong><span>atualiza a cada minuto</span></header>
    <div className="tv-grid">{tiles.map((tile) => <article key={tile.label} className={tile.tone}><span>{tile.label}</span><strong>{tile.value}</strong></article>)}</div>
  </div>;
}
