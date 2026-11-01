import { AutoRefresh } from "@/components/auto-refresh";
import { requireOperator } from "@/lib/operator/context";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

/** Big-number panel for a TV or second screen (refreshes every minute). */
export default async function OperatorTvPage() {
  const { client } = await requireOperator();
  const today = todayInBrazil();
  const since = new Date(`${today}T00:00:00-03:00`).toISOString();
  const [queue, waiting, salesToday, requests, tickets, overdue] = await Promise.all([
    client.from("applications").select("id", { count: "exact", head: true }).in("status", ["submitted", "in_review"]),
    client.from("applications").select("id", { count: "exact", head: true }).eq("status", "submitted").eq("customer_waiting", true),
    client.from("sales").select("sale_amount_cents").gte("created_at", since).neq("status", "cancelled").limit(1000),
    client.from("customer_requests").select("id", { count: "exact", head: true }).eq("status", "open"),
    client.from("support_tickets").select("id", { count: "exact", head: true }).neq("status", "closed"),
    client.rpc("billing_summary", { p_store_id: null }),
  ]);
  const salesCents = (salesToday.data ?? []).reduce((sum, row) => sum + Number(row.sale_amount_cents), 0);
  const overdueRow = ((overdue.data ?? []) as { bucket: string; installment_count: number; amount_cents: number }[]).find((row) => row.bucket === "overdue");
  const tiles = [
    { label: "Na fila de análise", value: String(queue.count ?? 0), tone: (queue.count ?? 0) > 0 ? "is-warn" : "" },
    { label: "Cliente esperando na loja", value: String(waiting.count ?? 0), tone: (waiting.count ?? 0) > 0 ? "is-bad" : "" },
    { label: "Vendido hoje", value: formatCents(salesCents), tone: "is-good" },
    { label: "Vendas hoje", value: String((salesToday.data ?? []).length), tone: "" },
    { label: "Pedidos de clientes", value: String(requests.count ?? 0), tone: (requests.count ?? 0) > 0 ? "is-warn" : "" },
    { label: "Chamados das lojas", value: String(tickets.count ?? 0), tone: (tickets.count ?? 0) > 0 ? "is-warn" : "" },
    { label: "Em atraso", value: formatCents(Number(overdueRow?.amount_cents ?? 0)), tone: "is-bad" },
  ];
  return <div className="tv-panel">
    <AutoRefresh seconds={60} />
    <header><strong>CredMaisPay · agora</strong><span>atualiza a cada minuto</span></header>
    <div className="tv-grid">{tiles.map((tile) => <article key={tile.label} className={tile.tone}><span>{tile.label}</span><strong>{tile.value}</strong></article>)}</div>
  </div>;
}
