import type { SupabaseClient } from "@supabase/supabase-js";
import { CheckCircle2, Clock3, FileInput, Percent } from "lucide-react";
import { DonutChart } from "@/components/charts";
import { MonthBars } from "@/components/month-bars";
import { Metric } from "@/components/ui";

const clock = () => Date.now();
const day = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(date);
const minutes = (value: number) => !Number.isFinite(value) ? "—" : value < 60 ? `${Math.round(value)} min` : `${(value / 60).toFixed(1).replace(".", ",")} h`;

/**
 * Credit analysis of the last 30 days for the queue and list pages: applications received, approval rate, average
 * time to the first decision and decisions today, the split of decisions and applications received per day.
 * Always drawn, with zeros when there is nothing yet. `metrics: false` keeps only the charts (the page has its own strip).
 */
export async function CreditOverview({ client, metrics = true }: { client: SupabaseClient; metrics?: boolean }) {
  const since = new Date(clock() - 30 * 86_400_000).toISOString();
  const [{ data: applications }, { data: decisions }] = await Promise.all([
    client.from("applications").select("id, submitted_at").not("submitted_at", "is", null).gte("submitted_at", since).limit(5000),
    client.from("application_decisions").select("application_id, action, created_at").gte("created_at", since).order("created_at").limit(5000),
  ]);
  const apps = (applications ?? []) as { id: string; submitted_at: string }[];
  const rows = (decisions ?? []) as { application_id: string; action: string; created_at: string }[];
  const submitted = new Map(apps.map((app) => [app.id, Date.parse(app.submitted_at)]));
  const first = new Map<string, number>();
  for (const row of rows) if (!first.has(row.application_id)) first.set(row.application_id, Date.parse(row.created_at));
  const waits = [...first].flatMap(([id, at]) => submitted.has(id) && at >= submitted.get(id)! ? [(at - submitted.get(id)!) / 60_000] : []);
  const count = (action: string) => rows.filter((row) => row.action === action).length;
  const approved = count("approved"), rejected = count("rejected"), info = count("needs_information");
  const now = clock(), today = day(new Date(now));
  const days = Array.from({ length: 14 }, (_, index) => new Date(now - (13 - index) * 86_400_000));
  const perDay = days.map((date) => ({ key: day(date), label: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit" }).format(date), value: apps.filter((app) => day(new Date(app.submitted_at)) === day(date)).length }));
  return <>
    {metrics && <div className="metric-grid">
      <Metric label="Recebidas em 30 dias" value={apps.length} note="Solicitações enviadas pelas lojas" trend={perDay.map((item) => item.value)} icon={<FileInput size={16} aria-hidden="true" />} />
      <Metric label="Taxa de aprovação" value={approved + rejected ? `${Math.round(approved / (approved + rejected) * 100)}%` : "—"} note={`${approved} aprovadas · ${rejected} recusadas`} icon={<Percent size={16} aria-hidden="true" />} />
      <Metric label="Tempo até a 1ª decisão" value={minutes(waits.length ? waits.reduce((sum, value) => sum + value, 0) / waits.length : Number.NaN)} note="Média dos últimos 30 dias" icon={<Clock3 size={16} aria-hidden="true" />} />
      <Metric label="Decididas hoje" value={rows.filter((row) => day(new Date(row.created_at)) === today).length} note="Aprovações, recusas e pedidos de documento" icon={<CheckCircle2 size={16} aria-hidden="true" />} />
    </div>}
    <div className="overview-grid">
      <section className="panel"><DonutChart title="Decisões" caption="Últimos 30 dias" center={String(rows.length)} centerLabel="decisões" slices={[
        { label: "Aprovadas", value: approved, display: String(approved), color: "var(--chart-2)" },
        { label: "Pedido de documento", value: info, display: String(info), color: "var(--chart-3)" },
        { label: "Recusadas", value: rejected, display: String(rejected), color: "var(--chart-4)" },
      ]} /></section>
      <section className="panel"><MonthBars title="Solicitações recebidas por dia" caption="Últimos 14 dias" points={perDay.map((item) => ({ ...item, display: `${item.value} solicitação(ões)` }))} /></section>
    </div>
  </>;
}
