import Link from "next/link";
import { AlarmClock, CheckCircle2, RotateCcw, Trash2 } from "lucide-react";
import { deleteTask, setTaskDone } from "@/app/actions/operator-tools";
import { TaskQuickAdd } from "@/components/operator/task-quick-add";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";

type Task = { id: string; title: string; due_at: string; application_id: string | null; done_at: string | null };
const isPast = (iso: string) => Date.parse(iso) <= Date.now();

/** Personal reminders: follow-ups and calls on a given day (notified when due). */
export default async function TasksPage({ searchParams }: { searchParams: Promise<{ filtro?: string; tarefa?: string; erro?: string }> }) {
  const { client, user } = await requireOperator();
  const params = await searchParams;
  const done = params.filtro === "feitas";
  let query = client.from("operator_tasks").select("id, title, due_at, application_id, done_at").eq("created_by", user.id).limit(300);
  query = done ? query.not("done_at", "is", null).order("done_at", { ascending: false }) : query.is("done_at", null).order("due_at");
  const { data, error } = await query;
  const tasks = (data ?? []) as Task[];

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Organização</p><h1>Lembretes</h1><p>Retornos e ligações para não esquecer. No horário marcado você recebe um aviso e o lembrete aparece na caixa de entrada.</p></div></div>
    {params.tarefa && <div className="info-banner" role="status">Lembrete criado.</div>}
    {params.erro && <ErrorNote>Informe o que fazer e quando.</ErrorNote>}
    <TaskQuickAdd back="/operador/tarefas" />
    <FilterChips active={done ? "feitas" : "abertas"} items={[{ key: "abertas", label: "A fazer", href: "/operador/tarefas" }, { key: "feitas", label: "Feitas", href: "/operador/tarefas?filtro=feitas" }]} />
    {error && <ErrorNote>Não foi possível carregar os lembretes.</ErrorNote>}
    {!error && tasks.length === 0 && <p className="empty-state">{done ? "Nenhum lembrete concluído." : "Nenhum lembrete pendente."}</p>}
    <ul className="task-list">{tasks.map((task) => <li key={task.id} className={!task.done_at && isPast(task.due_at) ? "is-due" : ""}>
      <AlarmClock size={16} />
      <div className="min-w-0"><strong>{task.title}</strong><small>{task.done_at ? `Feito em ${formatDateTime(task.done_at)}` : `${isPast(task.due_at) ? "Venceu" : "Para"} ${formatDateTime(task.due_at)}`}{task.application_id ? <> · <Link className="table-link" href={`/operador/solicitacoes/${task.application_id}`}>abrir solicitação</Link></> : null}</small></div>
      <form action={setTaskDone}><input type="hidden" name="id" value={task.id} /><input type="hidden" name="done" value={task.done_at ? "false" : "true"} /><button className="button-secondary" type="submit">{task.done_at ? <><RotateCcw size={14} /> Reabrir</> : <><CheckCircle2 size={14} /> Feito</>}</button></form>
      <form action={deleteTask}><input type="hidden" name="id" value={task.id} /><button className="table-link" type="submit" aria-label="Excluir lembrete"><Trash2 size={14} /></button></form>
    </li>)}</ul>
  </div>;
}
