import Link from "next/link";
import { AlarmClock, CheckCircle2, RotateCcw } from "lucide-react";
import { updateTask } from "@/app/actions/operator-edits";
import { deleteTask, setTaskDone } from "@/app/actions/operator-tools";
import { ConfirmAction } from "@/components/confirm-action";
import { TaskQuickAdd } from "@/components/operator/task-quick-add";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";

type Task = { id: string; title: string; due_at: string; application_id: string | null; done_at: string | null };
const isPast = (iso: string) => Date.parse(iso) <= Date.now();
/** "yyyy-mm-ddThh:mm" in Brazil time, for the datetime-local input. */
const brDateTime = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(iso)).replace(" ", "T");

/** Personal reminders: follow-ups and calls on a given day (notified when due). */
export default async function TasksPage({ searchParams }: { searchParams: Promise<{ filtro?: string; tarefa?: string; editada?: string; feita?: string; reaberta?: string; excluida?: string; erro?: string }> }) {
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
    {params.editada && <div className="info-banner" role="status">Lembrete atualizado.</div>}
    {params.feita && <div className="info-banner" role="status">Lembrete marcado como feito. Ele está em “Feitas”.</div>}
    {params.reaberta && <div className="info-banner" role="status">Lembrete reaberto. Ele voltou para “A fazer”.</div>}
    {params.excluida && <div className="info-banner" role="status">Lembrete excluído.</div>}
    {params.erro && <ErrorNote>{params.erro === "editar" ? "Não foi possível salvar o lembrete. Informe o que fazer (2 a 200 caracteres) e quando." : params.erro === "salvar" || params.erro === "excluir" ? "Não foi possível alterar este lembrete. Atualize a página e tente de novo; só quem criou o lembrete pode mudá-lo." : "Informe o que fazer e quando."}</ErrorNote>}
    <TaskQuickAdd back="/operador/tarefas" />
    <FilterChips active={done ? "feitas" : "abertas"} items={[{ key: "abertas", label: "A fazer", href: "/operador/tarefas" }, { key: "feitas", label: "Feitas", href: "/operador/tarefas?filtro=feitas" }]} />
    {error && <ErrorNote retry>Não foi possível carregar os lembretes.</ErrorNote>}
    {!error && tasks.length === 0 && <p className="empty-state">{done ? "Nenhum lembrete concluído ainda." : "Nenhum lembrete pendente. Crie um acima para lembrar de um retorno ou ligação."}</p>}
    {tasks.length === 300 && <p className="form-microcopy">Mostrando os 300 {done ? "concluídos mais recentes" : "lembretes mais próximos"}.</p>}
    <ul className="task-list">{tasks.map((task) => <li key={task.id} className={!task.done_at && isPast(task.due_at) ? "is-due" : ""}>
      <AlarmClock size={16} />
      <div className="min-w-0"><strong>{task.title}</strong><small>{task.done_at ? `Feito em ${formatDateTime(task.done_at)}` : `${isPast(task.due_at) ? "Venceu" : "Para"} ${formatDateTime(task.due_at)}`}{task.application_id ? <> · <Link className="table-link" href={`/operador/solicitacoes/${task.application_id}`}>abrir solicitação</Link></> : null}</small></div>
      <form action={setTaskDone}><input type="hidden" name="id" value={task.id} /><input type="hidden" name="done" value={task.done_at ? "false" : "true"} /><button className="button-secondary" type="submit">{task.done_at ? <><RotateCcw size={14} /> Reabrir</> : <><CheckCircle2 size={14} /> Marcar como feito</>}</button></form>
      {!task.done_at && <details className="boleto-details"><summary className="cursor-pointer font-semibold text-brand">Editar</summary>
        <form action={updateTask} className="boleto-form">
          <input type="hidden" name="id" value={task.id} />
          <label>O que fazer<input name="title" defaultValue={task.title} required minLength={2} maxLength={200} /></label>
          <label>Quando<input name="due_at" type="datetime-local" defaultValue={brDateTime(task.due_at)} required /></label>
          <button className="button-primary !min-h-9" type="submit">Salvar</button>
        </form>
      </details>}
      <ConfirmAction action={deleteTask} hidden={{ id: task.id }} label="Excluir" warning="O lembrete é apagado e não aparece mais na caixa de entrada." confirmLabel="Confirmo a exclusão do lembrete" />
    </li>)}</ul>
  </div>;
}
