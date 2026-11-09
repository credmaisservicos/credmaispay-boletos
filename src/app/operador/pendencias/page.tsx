import Link from "next/link";
import { requireOperator } from "@/lib/operator/context";
import { queueFilters, queueHref } from "@/lib/operator/task-queue.mjs";
import { saveQueueTask, completeQueueTask } from "@/app/actions/operator-task-queue";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { formatDateTime } from "@/lib/ui/labels";
import "./queue.css";

type Operator = { id: string; name: string };
type Task = { id: string; title: string; due_at: string; priority: string; assignee_id: string | null; created_by: string; updated_at: string; done_at: string | null; overdue: boolean; application_id: string | null; responsible_name: string; creator_name: string };
type Queue = { items: Task[]; count: number; operators: Operator[] };
type Params = Record<string, string | string[] | undefined>;
const priorities: Record<string, string> = { high: "Alta", normal: "Normal", low: "Baixa" };
const localTime = (value: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(value)).replace(" ", "T");

function TaskFields({ task, operators, prefix }: { task?: Task; operators: Operator[]; prefix: string }) {
  const assignee = task?.assignee_id ?? "";
  return <div className="grid gap-3 sm:grid-cols-2">
    <div className="form-field sm:col-span-2"><label htmlFor={`${prefix}-title`}>O que precisa ser feito?</label><input id={`${prefix}-title`} name="title" required minLength={2} maxLength={200} defaultValue={task?.title ?? ""} /></div>
    <div className="form-field"><label htmlFor={`${prefix}-due`}>Prazo (horário de Brasília)</label><input id={`${prefix}-due`} name="due_at" type="datetime-local" required defaultValue={task ? localTime(task.due_at) : ""} /></div>
    <div className="form-field"><label htmlFor={`${prefix}-priority`}>Prioridade</label><select id={`${prefix}-priority`} name="priority" defaultValue={task?.priority ?? "normal"}>{Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
    <div className="form-field sm:col-span-2"><label htmlFor={`${prefix}-assignee`}>Responsável</label><select id={`${prefix}-assignee`} name="assignee_id" defaultValue={assignee}><option value="">Eu, autor desta tarefa</option>{assignee && !operators.some(operator => operator.id === assignee) && <option value={assignee} disabled>{task?.responsible_name} (inativo; escolha outro responsável)</option>}{operators.map(operator => <option key={operator.id} value={operator.id}>{operator.name}</option>)}</select><p className="form-microcopy">Atribuir compartilha esta tarefa com o operador escolhido. Evite dados pessoais no título.</p></div>
  </div>;
}

export default async function OperatorTaskQueuePage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, user } = await requireOperator();
  const params = await searchParams, filters = queueFilters(params);
  const { data, error } = await client.rpc("operator_task_queue", { p_page: filters.page, p_query: filters.query, p_status: filters.status, p_priority: filters.priority, p_scope: filters.scope });
  const result = data && Array.isArray(data.items) && Array.isArray(data.operators) ? data as Queue : null;
  const hidden = <>{Object.entries({ estado: filters.status, prioridade: filters.priority, escopo: filters.scope, q: filters.query, pagina: String(filters.page) }).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}</>;
  return <div className="page-content"><div className="page-heading"><div><p className="eyebrow">Organização</p><h1>Fila de pendências</h1><p>Organize tarefas por responsável, prazo e prioridade. Concluir uma tarefa não executa decisões, cobranças ou repasses.</p></div><Link className="button-secondary" href="/operador/tarefas">Lembretes pessoais</Link></div>
    {params.salvo === "1" && <p className="info-banner" role="status">Tarefa atualizada. Ela pode ter saído do filtro atual.</p>}
    {params.erro && <ErrorNote>{params.erro === "versao" ? "Esta tarefa foi alterada por outra ação. Confira os dados atualizados antes de tentar novamente." : params.erro === "campos" ? "Confira título, prazo, prioridade e responsável." : "Não foi possível alterar esta tarefa. Somente o autor edita os campos; autor e responsável podem concluir ou reabrir. O responsável precisa estar ativo."}</ErrorNote>}
    <form method="get" className="search-form task-queue-filters" role="search"><div className="form-field queue-search"><label htmlFor="queue-search">Buscar tarefa</label><input id="queue-search" name="q" type="search" maxLength={100} defaultValue={filters.query} /></div>
      <div className="form-field"><label htmlFor="queue-state">Prazo e situação</label><select id="queue-state" name="estado" defaultValue={filters.status}><option value="open">Em aberto</option><option value="overdue">Atrasadas</option><option value="today">Para hoje</option><option value="upcoming">A partir de amanhã</option><option value="done">Concluídas</option></select></div>
      <div className="form-field"><label htmlFor="queue-priority">Prioridade</label><select id="queue-priority" name="prioridade" defaultValue={filters.priority}><option value="">Todas</option>{Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
      <div className="form-field queue-participation"><label htmlFor="queue-scope">Participação</label><select id="queue-scope" name="escopo" defaultValue={filters.scope}><option value="responsible">Sou responsável</option><option value="created">Criadas por mim</option><option value="participating">Todas em que participo</option></select></div><button type="submit" className="button-secondary">Filtrar</button>
    </form>
    {(error || !result) && <ErrorNote retry>Não foi possível carregar a fila de pendências.</ErrorNote>}
    {result && <><details className="detail-card mb-4"><summary className="table-link cursor-pointer">Nova tarefa</summary><form action={saveQueueTask} className="mt-4 grid gap-4">{hidden}<TaskFields operators={result.operators} prefix="new-task" /><div><PendingSubmit className="button-primary" pendingLabel="Salvando…">Criar tarefa</PendingSubmit></div></form></details>
      <p className="form-microcopy mb-3">{result.count} tarefa(s) neste filtro. Prioridade alta primeiro; dentro de cada prioridade, prazo mais próximo.</p>
      {result.count === 0 && <p className="empty-state">Nenhuma tarefa neste filtro.</p>}
      <div className="grid gap-3">{result.items.map(task => <section key={`${task.id}:${task.updated_at}`} className="detail-card" id={`tarefa-${task.id}`}><div className="flex flex-wrap items-start justify-between gap-2"><h2 className="break-words">{task.title}</h2><span className={`status-pill ${task.priority === "high" ? "status-pending" : "status-info"}`}>Prioridade {priorities[task.priority]?.toLowerCase()}</span></div><p className="mt-2">Responsável: <strong>{task.responsible_name}</strong> · Criada por {task.creator_name}</p><p className="mt-2">Prazo: <time dateTime={task.due_at}>{formatDateTime(task.due_at)}</time>{task.done_at ? <> · Concluída em {formatDateTime(task.done_at)}</> : task.overdue ? " · Atrasada" : " · Em aberto"}</p>
        <div className="mt-3 flex flex-wrap gap-3"><form action={completeQueueTask}>{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><input type="hidden" name="done" value={task.done_at ? "false" : "true"} /><PendingSubmit className="button-secondary" pendingLabel="Atualizando…">{task.done_at ? "Reabrir tarefa" : "Concluir tarefa"}</PendingSubmit></form>{task.application_id && <Link className="table-link" href={`/operador/solicitacoes/${task.application_id}`}>Abrir solicitação</Link>}</div>
        {task.created_by === user.id && !task.done_at && <details className="mt-4"><summary className="table-link cursor-pointer">Editar prazo, prioridade e responsável</summary><form action={saveQueueTask} className="mt-3 grid gap-4">{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><TaskFields task={task} operators={result.operators} prefix={task.id} /><div><PendingSubmit className="button-primary" pendingLabel="Salvando…">Salvar alterações</PendingSubmit></div></form></details>}
      </section>)}</div>
      <ListPagination page={filters.page} count={result.count} pageSize={25} href={page => queueHref(filters, page)} label="Páginas da fila de pendências" />
    </>}
  </div>;
}
