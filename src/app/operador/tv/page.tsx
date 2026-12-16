import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { AdminAlert, AdminHeading, AdminPanel } from "@/components/operator/admin-ui";
import { AdminWallRotator } from "@/components/operator/admin-wall-rotator";
import { requireOperator } from "@/lib/operator/context";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

function WallMetric({ label, value, hint, alert = false, unavailable = false }: { label: string; value: string; hint?: string; alert?: boolean; unavailable?: boolean }) {
  return <article className={`a2-wall-metric${alert ? " is-alert" : ""}`}><span>{label}</span><strong>{unavailable ? "—" : value}</strong>{hint && <small>{unavailable ? "Leitura indisponível" : hint}</small>}</article>;
}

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
  const queueUnavailable = queue.count === null || Boolean(queue.error);
  const waitingUnavailable = waiting.count === null || Boolean(waiting.error);
  const salesUnavailable = !salesToday.data || Boolean(salesToday.error);
  const overdueUnavailable = Boolean(overdue.error);
  const requestsUnavailable = requests.count === null || Boolean(requests.error);
  const ticketsUnavailable = tickets.count === null || Boolean(tickets.error);
  const failed = queueUnavailable || waitingUnavailable || salesUnavailable || overdueUnavailable || requestsUnavailable || ticketsUnavailable;
  const salesCents = Number(salesToday.data?.amount_cents ?? 0);
  const overdueRow = ((overdue.data ?? []) as { bucket: string; installment_count: number; amount_cents: number }[]).find((row) => row.bucket === "overdue");
  const overdueCents = Number(overdueRow?.amount_cents ?? 0);
  const now = new Date();
  const clock = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(now);
  const scenes = [
    { id: "queue", title: "Análise", children: <div className="a2-wall-grid"><WallMetric label="Clientes esperando na loja" value={String(waiting.count ?? 0)} hint={waiting.count ? "Priorize estas solicitações" : "Ninguém esperando agora"} alert={Boolean(waiting.count)} unavailable={waitingUnavailable} /><WallMetric label="Na fila de análise" value={String(queue.count ?? 0)} hint="Solicitações enviadas e em revisão" unavailable={queueUnavailable} /></div> },
    { id: "money", title: "Financeiro", children: <div className="a2-wall-grid"><WallMetric label="Vendido hoje" value={formatCents(salesCents)} hint={`${Number(salesToday.data?.sale_count ?? 0)} venda(s) até agora`} unavailable={salesUnavailable} /><WallMetric label="Em atraso" value={formatCents(overdueCents)} hint={`${Number(overdueRow?.installment_count ?? 0)} parcela(s)`} alert={Boolean(overdueCents)} unavailable={overdueUnavailable} /></div> },
    { id: "service", title: "Atendimento", children: <div className="a2-wall-grid"><WallMetric label="Pedidos de clientes abertos" value={String(requests.count ?? 0)} unavailable={requestsUnavailable} /><WallMetric label="Chamados de lojas abertos" value={String(tickets.count ?? 0)} unavailable={ticketsUnavailable} /></div> },
  ];
  return <main className="a2-wall">
    <AutoRefresh seconds={60} />
    <header className="a2-wall-header"><Link href="/operador/painel" className="a2-wall-brand">CredMaisPay <span>Operação</span></Link><div><span className="a2-wall-live" aria-hidden="true" />Atualiza a cada minuto · <time dateTime={now.toISOString()}>{clock}</time></div><Link className="a2-button" href="/operador/caixa">Abrir caixa</Link></header>
    <AdminHeading eyebrow="Painel para TV" title="Visão da operação" description="Indicadores em tela cheia para acompanhamento da equipe." />
    {failed && <AdminAlert tone="warning">Parte dos números não carregou. O painel tenta novamente em um minuto.</AdminAlert>}
    <AdminWallRotator scenes={scenes} />
    <AdminPanel title="Atalhos" description="Acesse a fila completa e os módulos da operação."><nav className="a2-wall-links"><Link href="/operador/fila">Fila de análise</Link><Link href="/operador/cobranca-hoje">Cobranças de hoje</Link><Link href="/operador/suporte">Atendimento</Link><Link href="/operador/saude">Saúde do sistema</Link></nav></AdminPanel>
  </main>;
}
