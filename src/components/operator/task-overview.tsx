import type { SupabaseClient } from "@supabase/supabase-js";
import { AlarmClock, CalendarCheck, CircleCheck, ListTodo } from "lucide-react";
import { DonutChart } from "@/components/charts";
import { MonthBars } from "@/components/month-bars";
import { Metric } from "@/components/ui";

type Row = { due_at: string; done_at: string | null; priority: string | null };
const clock = () => new Date();
const day = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(date);

/**
 * Summary of the operator's own tasks for the "Hoje" pages: open, late, due today and done in 7 days, the split of
 * open tasks by priority and the tasks done per day. Always drawn, with zeros when there is nothing yet.
 */
export async function TaskOverview({ client, userId, mine }: { client: SupabaseClient; userId: string; mine: "responsible" | "created" }) {
  const query = client.from("operator_tasks").select("due_at, done_at, priority").limit(2000);
  const { data } = await (mine === "created" ? query.eq("created_by", userId) : query.or(`assignee_id.eq.${userId},and(assignee_id.is.null,created_by.eq.${userId})`));
  const rows = (data ?? []) as Row[];
  const now = clock(), today = day(now);
  const open = rows.filter((row) => !row.done_at);
  const late = open.filter((row) => Date.parse(row.due_at) < now.getTime()).length;
  const dueToday = open.filter((row) => day(new Date(row.due_at)) === today).length;
  const days = Array.from({ length: 7 }, (_, index) => { const date = new Date(now.getTime() - (6 - index) * 86_400_000); return { key: day(date), label: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(date).replace(".", "") }; });
  const doneByDay = days.map((item) => ({ ...item, value: rows.filter((row) => row.done_at && day(new Date(row.done_at)) === item.key).length }));
  const doneWeek = doneByDay.reduce((sum, item) => sum + item.value, 0);
  const priority = (value: string) => open.filter((row) => (row.priority ?? "normal") === value).length;
  return <>
    <div className="metric-grid">
      <Metric label="Em aberto" value={open.length} note="Tarefas sem conclusão" icon={<ListTodo size={16} aria-hidden="true" />} />
      <Metric label="Atrasadas" value={late} note={late ? "Prazo já passou" : "Nenhuma atrasada"} accent={late > 0} icon={<AlarmClock size={16} aria-hidden="true" />} />
      <Metric label="Vencem hoje" value={dueToday} note="Até o fim do dia" icon={<CalendarCheck size={16} aria-hidden="true" />} />
      <Metric label="Concluídas em 7 dias" value={doneWeek} note="Ritmo da semana" trend={doneByDay.map((item) => item.value)} icon={<CircleCheck size={16} aria-hidden="true" />} />
    </div>
    <div className="overview-grid">
      <section className="panel"><DonutChart title="Em aberto por prioridade" center={String(open.length)} centerLabel="em aberto" slices={[
        { label: "Alta", value: priority("high"), display: String(priority("high")), color: "var(--chart-4)" },
        { label: "Normal", value: priority("normal"), display: String(priority("normal")), color: "var(--chart-1)" },
        { label: "Baixa", value: priority("low"), display: String(priority("low")), color: "var(--chart-2)" },
      ]} /></section>
      <section className="panel"><MonthBars title="Concluídas por dia" caption="Últimos 7 dias" points={doneByDay.map((item) => ({ key: item.key, label: item.label, value: item.value, display: `${item.value} tarefa(s)` }))} /></section>
    </div>
  </>;
}
