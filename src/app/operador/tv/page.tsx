import { AutoRefresh } from "@/components/auto-refresh";
import { CountUp } from "@/components/operator/count-up";
import { TvRotator } from "@/components/operator/tv-rotator";
import { requireOperator } from "@/lib/operator/context";
import { todayInBrazil } from "@/lib/ui/labels";
import "./tv.css";

/** Wall display for a TV or second screen: three scenes that rotate, readable from 3 m. The data refreshes every minute. */
export default async function OperatorTvPage() {
  const { client } = await requireOperator();
  const today = todayInBrazil();
  const since = new Date(`${today}T00:00:00-03:00`).toISOString();
  const [queue, waiting, salesToday, requests, tickets, overdue] = await Promise.all([
    client.from("applications").select("id", { count: "exact", head: true }).in("status", ["submitted", "in_review"]),
    client.from("applications").select("id", { count: "exact", head: true }).eq("status", "submitted").eq("customer_waiting", true),
    client.rpc("sales_since_summary", { p_since: since }).maybeSingle<{ sale_count: number; amount_cents: number }>(),
    client.from("customer_requests").select("id", { count: "exact", head: true }).eq("status", "open"),
    client.from("support_tickets").select("id", { count: "exact", head: true }).neq("status", "closed"),
    client.rpc("billing_summary", { p_store_id: null }),
  ]);
  const failed = [queue, waiting, salesToday, requests, tickets, overdue].some((result) => result.error);
  const salesCents = Number(salesToday.data?.amount_cents ?? 0);
  const overdueRow = ((overdue.data ?? []) as { bucket: string; installment_count: number; amount_cents: number }[]).find((row) => row.bucket === "overdue");
  const overdueCents = Number(overdueRow?.amount_cents ?? 0);
  const waitingCount = waiting.count ?? 0;
  const now = new Date();
  const scenes = [
    { key: "fila", title: "Análise", body: <>
      <article className={`tvw-card is-hero${waitingCount ? " is-bad" : ""}`}><span>{waitingCount ? <span className="om-live" aria-hidden="true" /> : null}Cliente esperando na loja</span><strong><CountUp value={waitingCount} /></strong><small>{waitingCount ? "Analise primeiro estes casos." : "Ninguém esperando agora."}</small></article>
      <article className="tvw-card"><span>Na fila de análise</span><strong><CountUp value={queue.count ?? 0} /></strong></article>
    </> },
    { key: "dinheiro", title: "Dinheiro", body: <>
      <article className="tvw-card is-hero"><span>Vendido hoje</span><strong><CountUp value={salesCents} format="brl" /></strong><small>{Number(salesToday.data?.sale_count ?? 0)} venda(s) até agora</small></article>
      <article className={`tvw-card${overdueCents ? " is-bad" : ""}`}><span>Em atraso</span><strong><CountUp value={overdueCents} format="brl" /></strong><small>{Number(overdueRow?.installment_count ?? 0)} parcela(s)</small></article>
    </> },
    { key: "atendimento", title: "Atendimento", body: <>
      <article className="tvw-card is-half"><span>Pedidos de clientes abertos</span><strong><CountUp value={requests.count ?? 0} /></strong></article>
      <article className="tvw-card is-half"><span>Chamados das lojas abertos</span><strong><CountUp value={tickets.count ?? 0} /></strong></article>
    </> },
  ];
  return <div className="tvw">
    <AutoRefresh seconds={60} />
    <header className="tvw-top"><strong>CredMaisPay · agora</strong><span><span className="om-live" aria-hidden="true" /> atualiza a cada minuto · <time className="tvw-clock" dateTime={now.toISOString()}>{new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(now)}</time></span></header>
    {failed && <p className="tvw-empty" role="alert">Parte dos números não carregou. O painel tenta de novo no próximo minuto.</p>}
    <TvRotator scenes={scenes} />
  </div>;
}
