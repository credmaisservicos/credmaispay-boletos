import Link from "next/link";
import { AlarmClock, CircleCheck } from "lucide-react";
import { TaskCard } from "@/components/operator/task-card";
import { TaskQuickAdd } from "@/components/operator/task-quick-add";
import { ErrorNote, FilterChips } from "@/components/ui";
import { TaskOverview } from "@/components/operator/task-overview";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";

type Task = { id: string; title: string; due_at: string; application_id: string | null; done_at: string | null; updated_at: string; customer_request_id:string|null; aftersale_event_id:string|null };
const nowIso = () => new Date().toISOString();
/** "yyyy-mm-ddThh:mm" in Brazil time, for the datetime-local input. */
const brDateTime = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(iso)).replace(" ", "T");

/** Personal reminders: follow-ups and calls on a given day (notified when due). */
export default async function TasksPage({ searchParams }: { searchParams: Promise<{ filtro?: string; tarefa?: string; editada?: string; feita?: string; reaberta?: string; excluida?: string; erro?: string }> }) {
  const { client, user } = await requireOperator();
  const params = await searchParams;
  const done = params.filtro === "feitas";
  let query = client.from("operator_tasks").select("id, title, due_at, application_id, done_at, updated_at, customer_request_id, aftersale_event_id").eq("created_by", user.id).limit(300);
  query = done ? query.not("done_at", "is", null).order("done_at", { ascending: false }) : query.is("done_at", null).order("due_at");
  const { data, error } = await query;
  const tasks = (data ?? []) as Task[];
  const now = Date.parse(nowIso());
  const overdueCount = done ? 0 : tasks.filter(task => Date.parse(task.due_at) <= now).length;

  return <div className="page-content reminders-page">
    <div className="page-heading"><div><p className="eyebrow">Hoje</p><h1>Lembretes</h1><p>Organize retornos, ligações e acompanhamentos. No horário marcado, o responsável recebe um aviso na caixa de entrada.</p></div><Link className="button-secondary" href="/operador/pendencias">Fila de pendências e responsáveis</Link></div>
    <TaskOverview client={client} userId={user.id} mine="created" />
    {params.tarefa && <div className="info-banner" role="status">Lembrete criado.</div>}
    {params.editada && <div className="info-banner" role="status">Lembrete atualizado.</div>}
    {params.feita && <div className="info-banner reminders-feedback" role="status"><span>Lembrete concluído.</span><Link className="button-secondary" href="/operador/tarefas?filtro=feitas">Ver concluídos</Link></div>}
    {params.reaberta && <div className="info-banner" role="status">Lembrete reaberto. Ele voltou para “A fazer” e receberá um novo aviso no horário agendado.</div>}
    {params.excluida && <div className="info-banner" role="status">Lembrete excluído.</div>}
    {params.erro && <ErrorNote>{params.erro === "editar" ? "Não foi possível salvar o lembrete. Informe o que fazer (2 a 200 caracteres) e quando." : params.erro === "salvar" || params.erro === "excluir" ? "Não foi possível alterar este lembrete. Atualize a página e tente de novo; só quem criou o lembrete pode mudá-lo." : "Informe o que fazer e quando."}</ErrorNote>}
    <section className="reminders-toolbar" aria-label="Organizar lembretes">
      <FilterChips active={done ? "feitas" : "abertas"} items={[{ key: "abertas", label: "A fazer", href: "/operador/tarefas" }, { key: "feitas", label: "Concluídos", href: "/operador/tarefas?filtro=feitas" }]} />
      <TaskQuickAdd key={params.erro === "tarefa" ? "error" : "create"} back="/operador/tarefas" initialOpen={params.erro === "tarefa"} />
    </section>
    {error && <ErrorNote retry>Não foi possível carregar os lembretes.</ErrorNote>}
    {!error && <section aria-labelledby="reminders-list-title">
      <div className="reminders-list-heading"><h2 id="reminders-list-title">{done ? "Concluídos" : "A fazer"}</h2>
        <p>{tasks.length} {tasks.length === 1 ? "lembrete exibido" : "lembretes exibidos"}{overdueCount > 0 ? ` · ${overdueCount} ${overdueCount === 1 ? "vencido" : "vencidos"}` : ""}</p>
      </div>
      {tasks.length === 0 ? <div className="reminders-empty">
        {done ? <CircleCheck size={26} aria-hidden="true" /> : <AlarmClock size={26} aria-hidden="true" />}
        <h3>{done ? "Nenhum lembrete concluído ainda" : "Tudo em dia por aqui"}</h3>
        <p>{done ? "Os lembretes que você concluir aparecerão nesta lista." : "Use Novo lembrete para agendar seu próximo retorno ou ligação."}</p>
        {done && <Link className="button-secondary" href="/operador/tarefas">Ver lembretes a fazer</Link>}
      </div> : <ul className="reminders-list">{tasks.map(task => <TaskCard key={`${task.id}:${task.updated_at}`} task={{
        ...task, dueLocal: brDateTime(task.due_at), dueLabel: formatDateTime(task.due_at),
        doneLabel: task.done_at ? formatDateTime(task.done_at) : null, overdue: !task.done_at && Date.parse(task.due_at) <= now,
      }} />)}</ul>}
      {tasks.length === 300 && <p className="form-microcopy">Mostrando os 300 {done ? "concluídos mais recentes" : "lembretes mais próximos"}.</p>}
    </section>}
  </div>;
}
