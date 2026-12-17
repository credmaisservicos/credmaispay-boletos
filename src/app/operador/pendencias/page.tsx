import { AdminConfirmAction } from "@/components/operator/admin-confirm-action";
import { AdminAlert, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPagination, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireOperator } from "@/lib/operator/context";
import { queueFilters, queueHref, queueProtocol, taskProtocolHref } from "@/lib/operator/task-queue.mjs";
import { searchTerm } from "@/lib/security/document-ref.mjs";
import { saveQueueTask, completeQueueTask, completeQueueTasks, claimQueueTask, moveQueueTask, deleteQueueTask, addQueueComment } from "@/app/actions/operator-task-queue";
import { quickTime, type QuickTime } from "@/lib/operator/quick-times";
import { QueueDnd } from "./queue-dnd";
import { OperatorTaskDisclosure } from "./operator-task-disclosure";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { formatDateTime } from "@/lib/ui/labels";
import "./operator-task-queue.css";

type Operator = { id: string; name: string };
type Task = { id: string; title: string; due_at: string; priority: string; assignee_id: string | null; created_by: string; updated_at: string; done_at: string | null; overdue: boolean; application_id: string | null; responsible_name: string; creator_name: string; customer_request_id:string|null; aftersale_event_id:string|null };
type Comment = { id: string; task_id: string; author_id: string; body: string; created_at: string };
type TeamCounts = { unassigned: number; done_week: number; by_person: { user_id: string; name: string; open: number; overdue: number }[] };
/** Task models: title and suggested deadline (a quick option from the shared helper). */
const templates: Record<string, { label: string; title: string; when: QuickTime }> = {
  ligar: { label: "Ligar para a loja", title: "Ligar para a loja", when: "amanha" },
  documento: { label: "Pedir documento", title: "Pedir documento à loja", when: "amanha" },
  pagamento: { label: "Conferir pagamento", title: "Conferir pagamento", when: "tarde" },
  contrato: { label: "Revisar contrato", title: "Revisar contrato", when: "segunda" },
};
type Queue = { items: Task[]; count: number; operators: Operator[] };
type Params = Record<string, string | string[] | undefined>;
const priorities: Record<string, string> = { high: "Alta", normal: "Normal", low: "Baixa" };
const clock = () => Date.now();
const brDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(ms));
const localTime = (value: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(value)).replace(" ", "T");

function TaskFields({ task, operators, prefix, protocol={type:'',id:''}, template }: { task?: Task; operators: Operator[]; prefix: string; protocol?:{type:string;id:string}; template?: { title: string; due: string } }) {
  const assignee = task?.assignee_id ?? "";
  const protocolType=task ? task.customer_request_id?'atendimento':task.aftersale_event_id?'pos-venda':'':protocol.type;
  const protocolId=task ? task.customer_request_id??task.aftersale_event_id??'':protocol.id;
  return <div className="otq-field-grid">
    <div className="otq-field is-wide"><label htmlFor={`${prefix}-title`}>O que precisa ser feito?</label><input id={`${prefix}-title`} name="title" required minLength={2} maxLength={200} defaultValue={task?.title ?? template?.title ?? (protocol.id ? `Retornar ${protocol.type === "atendimento" ? "atendimento" : "pós-venda"} #${protocol.id.slice(0,8).toUpperCase()}` : "")} /></div>
    <div className="otq-field"><label htmlFor={`${prefix}-due`}>Prazo (horário de Brasília)</label><input id={`${prefix}-due`} name="due_at" type="datetime-local" required defaultValue={task ? localTime(task.due_at) : template?.due ?? ""} /></div>
    <div className="otq-field"><label htmlFor={`${prefix}-priority`}>Prioridade</label><select id={`${prefix}-priority`} name="priority" defaultValue={task?.priority ?? "normal"}>{Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
    <div className="otq-field is-wide"><label htmlFor={`${prefix}-assignee`}>Responsável</label><select id={`${prefix}-assignee`} name="assignee_id" defaultValue={assignee}><option value="">Eu, autor desta tarefa</option>{assignee && !operators.some(operator => operator.id === assignee) && <option value={assignee} disabled>{task?.responsible_name} (inativo; escolha outro responsável)</option>}{operators.map(operator => <option key={operator.id} value={operator.id}>{operator.name}</option>)}</select><small>Atribuir compartilha esta tarefa com o operador escolhido. Evite dados pessoais no título.</small></div>
    <div className="otq-field"><label htmlFor={`${prefix}-protocol-type`}>Tipo de protocolo</label><select id={`${prefix}-protocol-type`} name="protocol_type" defaultValue={protocolType}><option value="">Sem vínculo</option><option value="atendimento">Atendimento</option><option value="pos-venda">Pós-venda</option></select></div>
    <div className="otq-field"><label htmlFor={`${prefix}-protocol-id`}>Código do protocolo (opcional)</label><input id={`${prefix}-protocol-id`} name="protocol_id" defaultValue={protocolId} maxLength={36}/><small>Os atalhos do atendimento ou pós-venda preenchem o código.</small></div>
  </div>;
}

export default async function OperatorTaskQueuePage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, user } = await requireOperator();
  const params = await searchParams, { term, ref } = searchTerm(params), filters = { ...queueFilters({ ...params, q: term }), ref }, protocol = queueProtocol(params);
  const invalidProtocol=Boolean(params.protocolo||params.protocolo_tipo)&&!protocol.id;
  const args={p_page:filters.page,p_query:filters.query,p_status:filters.status,p_priority:filters.priority,p_scope:filters.scope};
  const { data, error } = invalidProtocol ? {data:null,error:{code:"22023"}} : protocol.id ? await client.rpc("operator_task_queue_case",{...args,p_protocol_type:protocol.type,p_protocol_id:protocol.id}) : await client.rpc("operator_task_queue",args);
  const result = data && Array.isArray(data.items) && Array.isArray(data.operators) ? data as Queue : null;
  const fields = { filtro: filters.status, prioridade: filters.priority, escopo: filters.scope, q: ref ? "" : filters.query, ref, pagina: String(filters.page), protocolo_tipo: protocol.type, protocolo: protocol.id };
  const hidden = <>{Object.entries(fields).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}</>;
  const untyped = client as unknown as SupabaseClient;
  const operatorName = new Map((result?.operators ?? []).map(operator => [operator.id, operator.name]));
  // Team counters and comments come from the workflow migration; if it is missing the page still works.
  const teamResult = await untyped.rpc("operator_task_team_counts");
  const team = !teamResult.error && teamResult.data && Array.isArray(teamResult.data.by_person) ? teamResult.data as TeamCounts : null;
  const taskIds = (result?.items ?? []).map(task => task.id);
  const commentRows = taskIds.length ? (await untyped.from("operator_task_comments").select("id, task_id, author_id, body, created_at").in("task_id", taskIds).order("created_at").limit(500)).data as Comment[] | null : null;
  const commentsOf = (taskId: string) => (commentRows ?? []).filter(comment => comment.task_id === taskId);
  const modelKey = typeof params.modelo === "string" && Object.hasOwn(templates, params.modelo) ? params.modelo : "";
  const template = modelKey ? { title: templates[modelKey].title, due: localTime(quickTime(templates[modelKey].when, new Date(clock())).toISOString()) } : undefined;
  const maxOpen = Math.max(1, ...(team?.by_person ?? []).map(person => person.open));
  const todayKey = brDay(clock());
  const weekKey = brDay(clock() + 7 * 86_400_000);
  const items = result?.items ?? [];
  const columnOf = (task: Task) => task.done_at ? "done" : task.overdue ? "late" : brDay(Date.parse(task.due_at)) === todayKey ? "today" : brDay(Date.parse(task.due_at)) <= weekKey ? "week" : "later";
  const columns = filters.status === "done" ? [{ key: "done", title: "Concluídas", empty: "Nenhuma concluída." }] : [
    { key: "late", title: "Atrasadas", hint: "Prazo já passou", empty: "Nenhuma atrasada." },
    { key: "today", title: "Hoje", hint: "Até o fim do dia", empty: "Nada para hoje." },
    { key: "week", title: "Próximos 7 dias", hint: "Planeje a semana", empty: "Semana livre." },
    { key: "later", title: "Mais adiante", hint: "Depois de 7 dias", empty: "Nada mais adiante." },
  ];
  const kpis = [
    { label: "No filtro", value: result?.count ?? 0, note: "tarefas em todas as páginas" },
    { label: "Atrasadas", value: items.filter((task) => columnOf(task) === "late").length, note: "nesta página, prazo vencido" },
    { label: "Para hoje", value: items.filter((task) => columnOf(task) === "today").length, note: "nesta página, até o fim do dia" },
    { label: "Próximos 7 dias", value: items.filter((task) => columnOf(task) === "week").length, note: "nesta página, planeje a semana" },
  ];
  const dash = (value: number | undefined) => value === undefined ? "—" : value;
  return <AdminScreen><div className="otq-page">
    <AdminHeading eyebrow="Trabalho diário" title="Pendências" description="Organize tarefas por prazo, responsável e protocolo." actions={<a className="a2-button is-primary" href="#nova-tarefa">Nova tarefa</a>} />
    <nav className="otq-related" aria-label="Outras filas"><Link href="/operador/caixa">Caixa de entrada</Link><Link href="/operador/pendencias" aria-current="page">Pendências</Link><Link href="/operador/pos-venda">Pós-venda</Link><Link href="/operador/atendimentos">Atendimentos</Link></nav>
    {params.salvo === "1" && <AdminAlert tone="success">Tarefa atualizada. Ela pode ter saído do filtro atual.</AdminAlert>}
    {params.concluidas && <AdminAlert tone="success">{params.concluidas} tarefa(s) concluída(s){Number(params.falhas) > 0 && `; ${params.falhas} não puderam ser concluídas (alteradas por outra ação ou sem permissão)`}.</AdminAlert>}
    {params.excluida === "1" && <AdminAlert tone="success">Tarefa excluída.</AdminAlert>}
    {params.comentado === "1" && <AdminAlert tone="success">Comentário registrado.</AdminAlert>}
    {params.erro && <ErrorNote>{params.erro === "comentario" ? "Não foi possível registrar o comentário. Escreva de 1 a 1000 caracteres." : params.erro === "versao" ? "Esta tarefa foi alterada por outra ação. Confira os dados atualizados antes de tentar novamente." : params.erro === "campos" ? "Confira título, prazo, prioridade, responsável e código do protocolo." : "Não foi possível alterar esta tarefa. Somente o autor edita os campos; autor e responsável podem concluir ou reabrir. O responsável precisa estar ativo."}</ErrorNote>}
    {invalidProtocol && <AdminAlert tone="danger">Informe o tipo e o código completo do protocolo para filtrar.</AdminAlert>}
    {protocol.id && <AdminAlert>Pendências deste protocolo: {protocol.type} #{protocol.id.toUpperCase()}. Você vê apenas tarefas criadas por você ou atribuídas a você.</AdminAlert>}
    {(error || !result) && <ErrorNote retry>{error?.code==="P0002"?"Protocolo indisponível. Confira o tipo e o código informado.":"Não foi possível carregar a fila de pendências."}</ErrorNote>}
      <AdminPanel className="otq-filter-panel" title="Buscar e filtrar"><nav className="otq-tabs" aria-label="Prazo e situação">{[["open", "Em aberto"], ["overdue", "Atrasadas"], ["today", "Para hoje"], ["upcoming", "A partir de amanhã"], ["done", "Concluídas"]].map(([value, label]) => <Link key={value} href={queueHref({ ...filters, status: value })} aria-current={filters.status === value ? "page" : undefined}>{label}</Link>)}</nav>
        <form action="/operador/pendencias" method="get" className="otq-filter-form">{hidden}<label className="otq-search">Buscar<input name="q" defaultValue={filters.query} maxLength={100} placeholder="Título da tarefa" /></label><label>Participação<select name="escopo" defaultValue={filters.scope}><option value="responsible">Sou responsável</option><option value="created">Criadas por mim</option><option value="participating">Todas em que participo</option></select></label><label>Prioridade<select name="prioridade" defaultValue={filters.priority}><option value="">Todas</option>{Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Protocolo<select name="protocolo_tipo" defaultValue={protocol.type}><option value="">Todos</option><option value="atendimento">Atendimento</option><option value="pos-venda">Pós-venda</option></select></label><label>Código<input name="protocolo" defaultValue={protocol.id} maxLength={36} /></label><button className="a2-button is-primary" type="submit">Aplicar filtros</button>{(filters.query || filters.priority || protocol.id || filters.status !== "open") && <Link className="a2-button" href="/operador/pendencias">Limpar</Link>}</form>
      </AdminPanel>
    <div className="otq-layout">
      <AdminPanel className="otq-board" title="Tarefas por prazo" description={result ? `${result.count} ${result.count === 1 ? "tarefa" : "tarefas"} no filtro` : undefined}>
        {result && filters.status !== "done" && items.length > 0 && <form id="queue-bulk" action={completeQueueTasks}>{hidden}<PendingSubmit className="a2-button is-primary" pendingLabel="Concluindo…">Concluir selecionadas</PendingSubmit></form>}
        <QueueDnd fields={fields} className={`otq-board-columns${filters.status === "done" ? " has-done" : ""}`}>{columns.map((column) => { const cards = items.filter((task) => columnOf(task) === column.key); return <section key={column.key} className="otq-column" data-column={column.key} aria-labelledby={`col-${column.key}`}>
          <header><h3 id={`col-${column.key}`}>{column.title}</h3><span>{cards.length}</span></header>
          {cards.length === 0 ? <AdminEmpty title={column.empty} /> : <ul className="otq-cards">{cards.map((task) => <li key={`${task.id}:${task.updated_at}`} id={`tarefa-${task.id}`} className="otq-task" data-task-id={task.id} data-version={task.updated_at} draggable={task.created_by === user.id && !task.done_at}>
            <div className="otq-task-top">{!task.done_at && <label><input type="checkbox" name="ids" value={`${task.id}|${task.updated_at}`} form="queue-bulk" /><span className="sr-only">Selecionar para concluir: {task.title}</span></label>}<span>{priorities[task.priority] ?? "Normal"}</span><time dateTime={task.due_at}>{formatDateTime(task.due_at)}</time></div>
            <h4>{task.title}</h4>
            <small>{task.responsible_name} · criada por {task.creator_name}</small>
            <div className="otq-task-links">{taskProtocolHref(task) && <Link href={taskProtocolHref(task)!}>Protocolo</Link>}{task.application_id && <Link href={`/operador/solicitacoes/${task.application_id}`}>Solicitação</Link>}</div>
            <div className="otq-task-actions"><form action={completeQueueTask}>{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><input type="hidden" name="done" value={task.done_at ? "false" : "true"} /><PendingSubmit className="a2-button is-primary" pendingLabel="Atualizando…">{task.done_at ? "Reabrir" : "Concluir"}</PendingSubmit></form>
              {task.created_by === user.id && !task.done_at && <>
                <form action={moveQueueTask}>{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><PendingSubmit className="a2-button is-secondary" name="to" value="1d" pendingLabel="Adiando…">+1 dia</PendingSubmit><PendingSubmit className="a2-button is-secondary" name="to" value="segunda" pendingLabel="Adiando…">Segunda</PendingSubmit></form>
                {task.assignee_id && task.assignee_id !== user.id && <form action={claimQueueTask}>{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><PendingSubmit className="a2-button is-secondary" pendingLabel="Pegando…">Pegar para mim</PendingSubmit></form>}</>}
              <OperatorTaskDisclosure label={`Comentários (${commentsOf(task.id).length})`} title="Comentários da tarefa" description={task.title}><div className="otq-disclosure-fields">
                {commentsOf(task.id).length ? <ul className="queue-comments">{commentsOf(task.id).map(comment => <li key={comment.id}><b>{operatorName.get(comment.author_id) ?? "Operador"}</b> <time dateTime={comment.created_at}>{formatDateTime(comment.created_at)}</time><p>{comment.body}</p></li>)}</ul> : <p className="form-microcopy">Ainda não há comentários.</p>}
                <form action={addQueueComment} className="otq-task-form">{hidden}<input type="hidden" name="id" value={task.id} /><div className="otq-field"><label htmlFor={`comment-${task.id}`}>Novo comentário</label><textarea id={`comment-${task.id}`} name="body" required maxLength={1000} rows={3} /></div><div><PendingSubmit className="a2-button is-primary" pendingLabel="Enviando…">Comentar</PendingSubmit></div></form></div></OperatorTaskDisclosure>
              {task.created_by === user.id && !task.done_at && result && <OperatorTaskDisclosure label="Editar" title="Editar pendência"><form action={saveQueueTask} className="otq-task-form">{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><TaskFields task={task} operators={result.operators} prefix={task.id} /><div><PendingSubmit className="a2-button is-primary" pendingLabel="Salvando…">Salvar alterações</PendingSubmit></div></form></OperatorTaskDisclosure>}
              {task.created_by === user.id && <AdminConfirmAction action={deleteQueueTask} hidden={{ ...fields, id: task.id, version: task.updated_at }} label="Excluir" warning="A tarefa e os comentários dela serão removidos para todos. Só o autor pode excluir." confirmLabel="Confirmo a exclusão desta tarefa" />}</div>
          </li>)}</ul>}
        </section>; })}</QueueDnd>
        {result && <AdminPagination page={filters.page} count={result.count} pageSize={25} href={page => queueHref(filters, page)} label="Páginas da fila de pendências" />}
      </AdminPanel>
      {result && <AdminPanel className="otq-new" title="Nova tarefa" description="Defina o prazo e o responsável. A pessoa escolhida recebe aviso na caixa de entrada."><nav className="queue-templates" aria-label="Modelos de tarefa">{Object.entries(templates).map(([key, model]) => <Link key={key} href={`${queueHref(filters)}&modelo=${key}#nova-tarefa`} aria-current={key === modelKey ? "true" : undefined}>{model.label}</Link>)}</nav><form key={modelKey || "blank"} action={saveQueueTask} className="otq-task-form">{hidden}<TaskFields operators={result.operators} prefix="new-task" protocol={protocol} template={template} /><PendingSubmit className="a2-button is-primary" pendingLabel="Salvando…">Criar tarefa</PendingSubmit></form></AdminPanel>}

    </div>
    {result && <AdminMetrics>{kpis.map((kpi) => <AdminMetric key={kpi.label} label={kpi.label} value={kpi.value} hint={kpi.note} />)}<AdminMetric label="Sem responsável" value={dash(team?.unassigned)} hint="Tarefas abertas criadas por você" /><AdminMetric label="Concluídas na semana" value={dash(team?.done_week)} hint="Pela equipe, em 7 dias" /></AdminMetrics>}
      <AdminPanel title="Resumo da equipe" description="Distribuição das tarefas abertas por responsável.">
        {team ? team.by_person.length ? <ul className="otq-team-bars">{team.by_person.map(person => <li key={person.user_id}><div><span>{person.name}</span><span className="otq-track" role="img" aria-label={`${person.open} abertas, ${person.overdue} atrasadas`}><i style={{ width: `${Math.round((person.open / maxOpen) * 100)}%` }} /></span><b>{person.open}</b><small>{person.overdue} atrasadas</small></div></li>)}</ul> : <AdminEmpty title="Nenhuma tarefa aberta" description="Tarefas atribuídas ou criadas por você aparecem aqui." /> : <AdminAlert tone="warning">Contadores da equipe indisponíveis no momento.</AdminAlert>}
      </AdminPanel>
  </div></AdminScreen>;
}
