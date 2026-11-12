import { ModalAction } from "@/components/modal-action";
import Link from "next/link";
import { requireOperator } from "@/lib/operator/context";
import { queueFilters, queueHref, queueProtocol, taskProtocolHref } from "@/lib/operator/task-queue.mjs";
import { saveQueueTask, completeQueueTask } from "@/app/actions/operator-task-queue";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { formatDateTime } from "@/lib/ui/labels";
import "./queue.css";

type Operator = { id: string; name: string };
type Task = { id: string; title: string; due_at: string; priority: string; assignee_id: string | null; created_by: string; updated_at: string; done_at: string | null; overdue: boolean; application_id: string | null; responsible_name: string; creator_name: string; customer_request_id:string|null; aftersale_event_id:string|null };
type Queue = { items: Task[]; count: number; operators: Operator[] };
type Params = Record<string, string | string[] | undefined>;
const priorities: Record<string, string> = { high: "Alta", normal: "Normal", low: "Baixa" };
const clock = () => Date.now();
const brDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(ms));
const localTime = (value: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(value)).replace(" ", "T");

function TaskFields({ task, operators, prefix, protocol={type:'',id:''} }: { task?: Task; operators: Operator[]; prefix: string; protocol?:{type:string;id:string} }) {
  const assignee = task?.assignee_id ?? "";
  const protocolType=task ? task.customer_request_id?'atendimento':task.aftersale_event_id?'pos-venda':'':protocol.type;
  const protocolId=task ? task.customer_request_id??task.aftersale_event_id??'':protocol.id;
  return <div className="grid gap-3 sm:grid-cols-2">
    <div className="form-field sm:col-span-2"><label htmlFor={`${prefix}-title`}>O que precisa ser feito?</label><input id={`${prefix}-title`} name="title" required minLength={2} maxLength={200} defaultValue={task?.title ?? (protocol.id ? `Retornar ${protocol.type === "atendimento" ? "atendimento" : "pós-venda"} #${protocol.id.slice(0,8).toUpperCase()}` : "")} /></div>
    <div className="form-field"><label htmlFor={`${prefix}-due`}>Prazo (horário de Brasília)</label><input id={`${prefix}-due`} name="due_at" type="datetime-local" required defaultValue={task ? localTime(task.due_at) : ""} /></div>
    <div className="form-field"><label htmlFor={`${prefix}-priority`}>Prioridade</label><select id={`${prefix}-priority`} name="priority" defaultValue={task?.priority ?? "normal"}>{Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
    <div className="form-field sm:col-span-2"><label htmlFor={`${prefix}-assignee`}>Responsável</label><select id={`${prefix}-assignee`} name="assignee_id" defaultValue={assignee}><option value="">Eu, autor desta tarefa</option>{assignee && !operators.some(operator => operator.id === assignee) && <option value={assignee} disabled>{task?.responsible_name} (inativo; escolha outro responsável)</option>}{operators.map(operator => <option key={operator.id} value={operator.id}>{operator.name}</option>)}</select><p className="form-microcopy">Atribuir compartilha esta tarefa com o operador escolhido. Evite dados pessoais no título.</p></div>
    <div className="form-field"><label htmlFor={`${prefix}-protocol-type`}>Tipo de protocolo</label><select id={`${prefix}-protocol-type`} name="protocol_type" defaultValue={protocolType}><option value="">Sem vínculo</option><option value="atendimento">Atendimento</option><option value="pos-venda">Pós-venda</option></select></div>
    <div className="form-field"><label htmlFor={`${prefix}-protocol-id`}>Código completo do protocolo (opcional)</label><input id={`${prefix}-protocol-id`} name="protocol_id" defaultValue={protocolId} maxLength={36}/><p className="form-microcopy">Os atalhos do atendimento ou pós-venda preenchem o código. Para retirar o vínculo, selecione “Sem vínculo” e apague o código.</p></div>
  </div>;
}

export default async function OperatorTaskQueuePage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, user } = await requireOperator();
  const params = await searchParams, filters = queueFilters(params), protocol = queueProtocol(params);
  const invalidProtocol=Boolean(params.protocolo||params.protocolo_tipo)&&!protocol.id;
  const args={p_page:filters.page,p_query:filters.query,p_status:filters.status,p_priority:filters.priority,p_scope:filters.scope};
  const { data, error } = invalidProtocol ? {data:null,error:{code:"22023"}} : protocol.id ? await client.rpc("operator_task_queue_case",{...args,p_protocol_type:protocol.type,p_protocol_id:protocol.id}) : await client.rpc("operator_task_queue",args);
  const result = data && Array.isArray(data.items) && Array.isArray(data.operators) ? data as Queue : null;
  const hidden = <>{Object.entries({ filtro: filters.status, prioridade: filters.priority, escopo: filters.scope, q: filters.query, pagina: String(filters.page), protocolo_tipo: protocol.type, protocolo: protocol.id }).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}</>;
  const todayKey = brDay(clock());
  const weekKey = brDay(clock() + 7 * 86_400_000);
  const items = result?.items ?? [];
  const columnOf = (task: Task) => task.done_at ? "done" : task.overdue ? "late" : brDay(Date.parse(task.due_at)) === todayKey ? "today" : brDay(Date.parse(task.due_at)) <= weekKey ? "week" : "later";
  const columns = [
    { key: "late", title: "Atrasadas", hint: "Prazo já passou", empty: "Nenhuma atrasada." },
    { key: "today", title: "Hoje", hint: "Até o fim do dia", empty: "Nada para hoje." },
    { key: "week", title: "Próximos 7 dias", hint: "Planeje a semana", empty: "Semana livre." },
    { key: "later", title: "Mais adiante", hint: "Depois de 7 dias", empty: "Nada mais adiante." },
    ...(filters.status === "done" ? [{ key: "done", title: "Concluídas", hint: "Feitas", empty: "Nenhuma concluída." }] : []),
  ];
  const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
  return <div className="page-content board-page">
    <div className="page-heading"><div><p className="eyebrow">Hoje</p><h1>Fila de pendências</h1><p>Tarefas da equipe por prazo. Concluir uma tarefa não encerra o protocolo nem executa decisões, cobranças ou antecipações.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/operador/tarefas">Meus lembretes</Link><a className="button-primary" href="#nova-tarefa">Nova tarefa</a></div></div>
    {params.salvo === "1" && <p className="info-banner" role="status">Tarefa atualizada. Ela pode ter saído do filtro atual.</p>}
    {params.erro && <ErrorNote>{params.erro === "versao" ? "Esta tarefa foi alterada por outra ação. Confira os dados atualizados antes de tentar novamente." : params.erro === "campos" ? "Confira título, prazo, prioridade, responsável e código do protocolo." : "Não foi possível alterar esta tarefa. Somente o autor edita os campos; autor e responsável podem concluir ou reabrir. O responsável precisa estar ativo."}</ErrorNote>}
    {invalidProtocol && <p className="form-error" role="alert">Informe o tipo e o código completo do protocolo para filtrar.</p>}
    {protocol.id && <p className="info-banner">Pendências deste protocolo: {protocol.type} #{protocol.id.toUpperCase()}. Você vê apenas tarefas criadas por você ou atribuídas a você.</p>}
    <div className="board-toolbar">
      <ul className="board-counts" aria-label="Resumo do quadro">{columns.map((column) => <li key={column.key} className={`is-${column.key}`}><b>{items.filter((task) => columnOf(task) === column.key).length}</b> {column.title.toLowerCase()}</li>)}<li><b>{result?.count ?? 0}</b> no filtro</li></ul>
      <details className="board-filters" open={Boolean(filters.query || filters.priority || filters.status !== "open" || filters.scope !== "responsible" || protocol.id)}>
        <summary className="button-secondary">Filtrar</summary>
        <form method="get" className="search-form task-queue-filters" role="search"><div className="form-field queue-search"><label htmlFor="queue-search">Buscar tarefa</label><input id="queue-search" name="q" type="search" maxLength={100} defaultValue={filters.query} /></div>
          <div className="form-field"><label htmlFor="queue-state">Prazo e situação</label><select id="queue-state" name="filtro" defaultValue={filters.status}><option value="open">Em aberto</option><option value="overdue">Atrasadas</option><option value="today">Para hoje</option><option value="upcoming">A partir de amanhã</option><option value="done">Concluídas</option></select></div>
          <div className="form-field"><label htmlFor="queue-priority">Prioridade</label><select id="queue-priority" name="prioridade" defaultValue={filters.priority}><option value="">Todas</option>{Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          <div className="form-field queue-participation"><label htmlFor="queue-scope">Participação</label><select id="queue-scope" name="escopo" defaultValue={filters.scope}><option value="responsible">Sou responsável</option><option value="created">Criadas por mim</option><option value="participating">Todas em que participo</option></select></div><div className="form-field"><label htmlFor="queue-protocol-type">Tipo de protocolo</label><select id="queue-protocol-type" name="protocolo_tipo" defaultValue={protocol.type}><option value="">Todos</option><option value="atendimento">Atendimento</option><option value="pos-venda">Pós-venda</option></select></div><div className="form-field"><label htmlFor="queue-protocol">Código do protocolo</label><input id="queue-protocol" name="protocolo" defaultValue={protocol.id} maxLength={36}/></div><button type="submit" className="button-secondary">Filtrar</button>
        </form>
      </details>
    </div>
    {(error || !result) && <ErrorNote retry>{error?.code==="P0002"?"Protocolo indisponível. Confira o tipo e o código informado.":"Não foi possível carregar a fila de pendências."}</ErrorNote>}
    <div className="board" id="tarefas-protocolo">{columns.map((column) => { const cards = items.filter((task) => columnOf(task) === column.key); return <section key={column.key} className={`board-column is-${column.key}`} aria-labelledby={`col-${column.key}`}>
      <header><h2 id={`col-${column.key}`}>{column.title}</h2><span>{cards.length}</span><small>{column.hint}</small></header>
      {cards.length === 0 ? <p className="board-empty">{column.empty}</p> : <ul>{cards.map((task) => <li key={`${task.id}:${task.updated_at}`} id={`tarefa-${task.id}`} className={`board-card is-${task.priority}`}>
        <div className="board-card-top"><span className="board-priority">{priorities[task.priority] ?? "Normal"}</span><time dateTime={task.due_at}>{formatDateTime(task.due_at)}</time></div>
        <h3>{task.title}</h3>
        <div className="board-card-people"><span className="board-avatar" title={`Responsável: ${task.responsible_name}`}>{initials(task.responsible_name)}</span><small>{task.responsible_name}<br />criada por {task.creator_name}</small></div>
        <div className="board-card-links">{taskProtocolHref(task) && <Link className="row-subtle-link" href={taskProtocolHref(task)!}>Protocolo</Link>}{task.application_id && <Link className="row-subtle-link" href={`/operador/solicitacoes/${task.application_id}`}>Solicitação</Link>}</div>
        <div className="board-card-actions"><form action={completeQueueTask}>{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><input type="hidden" name="done" value={task.done_at ? "false" : "true"} /><PendingSubmit className="button-secondary" pendingLabel="Atualizando…">{task.done_at ? "Reabrir" : "Concluir"}</PendingSubmit></form>
          {task.created_by === user.id && !task.done_at && result && <ModalAction label="Editar" title="Editar pendência"><form action={saveQueueTask} className="mt-3 grid gap-4">{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><TaskFields task={task} operators={result.operators} prefix={task.id} /><div><PendingSubmit className="button-primary" pendingLabel="Salvando…">Salvar alterações</PendingSubmit></div></form></ModalAction>}</div>
      </li>)}</ul>}
    </section>; })}</div>
    {result && <ListPagination page={filters.page} count={result.count} pageSize={25} href={page => queueHref(filters, page)} label="Páginas da fila de pendências" />}
    {result && <section className="detail-card board-new" id="nova-tarefa"><h2>Nova tarefa</h2><p className="form-microcopy">Defina o que precisa ser feito, o prazo, a prioridade e quem cuida. O responsável é avisado na caixa de entrada no horário.</p><form action={saveQueueTask} className="mt-3 grid gap-4">{hidden}<TaskFields operators={result.operators} prefix="new-task" protocol={protocol} /><div><PendingSubmit className="button-primary" pendingLabel="Salvando…">Criar tarefa</PendingSubmit></div></form></section>}
  </div>;
}
