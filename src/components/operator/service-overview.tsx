import type { SupabaseClient } from "@supabase/supabase-js";
import { Clock3, Inbox, MessageSquareReply, Sparkles } from "lucide-react";
import { DonutChart } from "@/components/charts";
import { MonthBars } from "@/components/month-bars";
import { Metric } from "@/components/ui";

type Row = { status: string; created_at: string; answered_at: string | null; group: string };
const clock = () => Date.now();
const day = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(date);
const KINDS: Record<string, string> = { renegociacao: "Renegociação", segunda_via: "Segunda via", duvida: "Dúvida", nao_reconheco: "Não reconhece", golpe: "Golpe" };
const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--muted)"];

function hours(ms: number) {
  if (!Number.isFinite(ms)) return "—";
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes} min` : `${(minutes / 60).toFixed(1).replace(".", ",")} h`;
}

/**
 * Summary of the customer requests (app) or store tickets for the "Hoje" pages: waiting now, answered in 7 days,
 * average first answer time and new today, the split of the last 30 days and new per day. Always drawn, with zeros.
 */
export async function ServiceOverview({ client, source }: { client: SupabaseClient; source: "customer" | "store" }) {
  const since = new Date(clock() - 30 * 86_400_000).toISOString();
  const [{ data }, { count: waiting }] = await Promise.all(source === "customer"
    ? [client.from("customer_requests").select("status, created_at, responded_at, kind").gte("created_at", since).limit(3000),
      client.from("customer_requests").select("id", { count: "exact", head: true }).eq("status", "open")]
    : [client.from("support_tickets").select("status, created_at, closed_at, last_message_at").gte("created_at", since).limit(3000),
      client.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "open")]);
  const rows: Row[] = ((data ?? []) as Record<string, string | null>[]).map((row) => source === "customer"
    ? { status: String(row.status), created_at: String(row.created_at), answered_at: row.responded_at, group: KINDS[String(row.kind)] ?? "Outros pedidos" }
    : { status: String(row.status), created_at: String(row.created_at), answered_at: row.status === "open" ? null : row.closed_at ?? row.last_message_at, group: row.status === "open" ? "Esperando" : row.status === "answered" ? "Respondidos" : "Encerrados" });
  const now = clock(), today = day(new Date(now));
  const answered = rows.filter((row) => row.answered_at);
  const answeredWeek = answered.filter((row) => now - Date.parse(String(row.answered_at)) < 7 * 86_400_000).length;
  const average = answered.length ? answered.reduce((sum, row) => sum + Math.max(0, Date.parse(String(row.answered_at)) - Date.parse(row.created_at)), 0) / answered.length : Number.NaN;
  const groups = [...new Set(rows.map((row) => row.group))];
  const order = source === "customer" ? [...Object.values(KINDS), "Outros pedidos"] : ["Esperando", "Respondidos", "Encerrados"];
  const slices = order.map((label, index) => ({ label, color: COLORS[index % COLORS.length], value: rows.filter((row) => row.group === label).length }))
    .filter((slice) => slice.value > 0 || source === "store" || groups.length === 0 && slice.label !== "Outros pedidos");
  const days = Array.from({ length: 14 }, (_, index) => new Date(now - (13 - index) * 86_400_000));
  const perDay = days.map((date) => ({ key: day(date), label: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit" }).format(date), value: rows.filter((row) => day(new Date(row.created_at)) === day(date)).length }));
  const noun = source === "customer" ? "pedido(s)" : "chamado(s)";
  return <>
    <div className="metric-grid">
      <Metric label="Esperando resposta" value={waiting ?? 0} note={waiting ? "Responda os mais antigos primeiro" : "Nada esperando"} accent={Boolean(waiting)} icon={<Inbox size={16} aria-hidden="true" />} />
      <Metric label="Respondidos em 7 dias" value={answeredWeek} note={`${noun} com resposta`} icon={<MessageSquareReply size={16} aria-hidden="true" />} />
      <Metric label="Tempo médio de resposta" value={hours(average)} note="Últimos 30 dias" icon={<Clock3 size={16} aria-hidden="true" />} />
      <Metric label="Novos hoje" value={perDay.at(-1)?.key === today ? perDay.at(-1)!.value : 0} note="Desde a meia-noite" trend={perDay.map((item) => item.value)} icon={<Sparkles size={16} aria-hidden="true" />} />
    </div>
    <div className="overview-grid">
      <section className="panel"><DonutChart title={source === "customer" ? "Pedidos por assunto" : "Chamados por situação"} caption="Últimos 30 dias" center={String(rows.length)} centerLabel={noun}
        slices={slices.map((slice) => ({ ...slice, display: String(slice.value) }))} /></section>
      <section className="panel"><MonthBars title={source === "customer" ? "Pedidos novos por dia" : "Chamados novos por dia"} caption="Últimos 14 dias" points={perDay.map((item) => ({ ...item, display: `${item.value} ${noun}` }))} /></section>
    </div>
  </>;
}
