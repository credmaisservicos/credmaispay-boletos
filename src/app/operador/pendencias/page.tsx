import { ModalAction } from "@/components/modal-action";
import { OperatorRelatedNav } from "@/components/operator/related-nav";
import { ConfirmAction } from "@/components/confirm-action";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireOperator } from "@/lib/operator/context";
import { queueFilters, queueHref, queueProtocol, taskProtocolHref } from "@/lib/operator/task-queue.mjs";
import { searchTerm } from "@/lib/security/document-ref.mjs";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { saveQueueTask, completeQueueTask, completeQueueTasks, claimQueueTask, moveQueueTask, deleteQueueTask, addQueueComment } from "@/app/actions/operator-task-queue";
import { quickTime, type QuickTime } from "@/lib/operator/quick-times";
import { QueueDnd } from "./queue-dnd";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { formatDateTime } from "@/lib/ui/labels";
import "./queue.css";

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
  return <div className="grid gap-3 sm:grid-cols-2">
    <div className="form-field sm:col-span-2"><label htmlFor={`${prefix}-title`}>O que precisa ser feito?</label><input id={`${prefix}-title`} name="title" required minLength={2} maxLength={200} defaultValue={task?.title ?? template?.title ?? (protocol.id ? `Retornar ${protocol.type === "atendimento" ? "atendimento" : "pós-venda"} #${protocol.id.slice(0,8).toUpperCase()}` : "")} /></div>
    <div className="form-field"><label htmlFor={`${prefix}-due`}>Prazo (horário de Brasília)</label><input id={`${prefix}-due`} name="due_at" type="datetime-local" required defaultValue={task ? localTime(task.due_at) : template?.due ?? ""} /></div>
    <div className="form-field"><label htmlFor={`${prefix}-priority`}>Prioridade</label><select id={`${prefix}-priority`} name="priority" defaultValue={task?.priority ?? "normal"}>{Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
    <div className="form-field sm:col-span-2"><label htmlFor={`${prefix}-assignee`}>Responsável</label><select id={`${prefix}-assignee`} name="assignee_id" defaultValue={assignee}><option value="">Eu, autor desta tarefa</option>{assignee && !operators.some(operator => operator.id === assignee) && <option value={assignee} disabled>{task?.responsible_name} (inativo; escolha outro responsável)</option>}{operators.map(operator => <option key={operator.id} value={operator.id}>{operator.name}</option>)}</select><p className="form-microcopy">Atribuir compartilha esta tarefa com o operador escolhido. Evite dados pessoais no título.</p></div>
    <div className="form-field"><label htmlFor={`${prefix}-protocol-type`}>Tipo de protocolo</label><select id={`${prefix}-protocol-type`} name="protocol_type" defaultValue={protocolType}><option value="">Sem vínculo</option><option value="atendimento">Atendimento</option><option value="pos-venda">Pós-venda</option></select></div>
    <div className="form-field"><label htmlFor={`${prefix}-protocol-id`}>Código completo do protocolo (opcional)</label><input id={`${prefix}-protocol-id`} name="protocol_id" defaultValue={protocolId} maxLength={36}/><p className="form-microcopy">Os atalhos do atendimento ou pós-venda preenchem o código. Para retirar o vínculo, selecione “Sem vínculo” e apague o código.</p></div>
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
  return <div className="page-content ob-page queue-page">
    <div className="ob-hello"><h1>Fila de pendências</h1>
      <div className="ob-acts">
        <a className="ob-btn is-dark" href="#nova-tarefa"><span className="ob-btn-icon" aria-hidden="true">+</span>Nova tarefa</a></div></div>
    <OperatorRelatedNav current="pendencias" />
    {params.salvo === "1" && <p className="info-banner" role="status">Tarefa atualizada. Ela pode ter saído do filtro atual.</p>}
    {params.concluidas && <p className="info-banner" role="status">{params.concluidas} tarefa(s) concluída(s){Number(params.falhas) > 0 && `; ${params.falhas} não puderam ser concluídas (alteradas por outra ação ou sem permissão)`}.</p>}
    {params.excluida === "1" && <p className="info-banner" role="status">Tarefa excluída.</p>}
    {params.comentado === "1" && <p className="info-banner" role="status">Comentário registrado.</p>}
    {params.erro && <ErrorNote>{params.erro === "comentario" ? "Não foi possível registrar o comentário. Escreva de 1 a 1000 caracteres." : params.erro === "versao" ? "Esta tarefa foi alterada por outra ação. Confira os dados atualizados antes de tentar novamente." : params.erro === "campos" ? "Confira título, prazo, prioridade, responsável e código do protocolo." : "Não foi possível alterar esta tarefa. Somente o autor edita os campos; autor e responsável podem concluir ou reabrir. O responsável precisa estar ativo."}</ErrorNote>}
    {invalidProtocol && <p className="form-error" role="alert">Informe o tipo e o código completo do protocolo para filtrar.</p>}
    {protocol.id && <p className="info-banner">Pendências deste protocolo: {protocol.type} #{protocol.id.toUpperCase()}. Você vê apenas tarefas criadas por você ou atribuídas a você.</p>}
    {(error || !result) && <ErrorNote retry>{error?.code==="P0002"?"Protocolo indisponível. Confira o tipo e o código informado.":"Não foi possível carregar a fila de pendências."}</ErrorNote>}
      <section className="ob-card queue-filters-card" aria-labelledby="queue-filters-title"><h2 id="queue-filters-title">Buscar e filtrar</h2>
        <ListToolbar key={queueHref(filters)} action="/operador/pendencias" label="Filtrar tarefas" sealedSearch hidden={{ filtro: filters.status }}
          search={{ name: "q", value: filters.query, maxLength: 100, placeholder: "Buscar tarefa" }}
          filterCount={[filters.scope !== "responsible", filters.priority, protocol.id].filter(Boolean).length}
          filters={<>
            <label htmlFor="queue-scope">Participação<select id="queue-scope" name="escopo" defaultValue={filters.scope}><option value="responsible">Sou responsável</option><option value="created">Criadas por mim</option><option value="participating">Todas em que participo</option></select></label>
            <label htmlFor="queue-priority">Prioridade<select id="queue-priority" name="prioridade" defaultValue={filters.priority}><option value="">Todas</option>{Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label htmlFor="queue-protocol-type">Tipo de protocolo<select id="queue-protocol-type" name="protocolo_tipo" defaultValue={protocol.type}><option value="">Todos</option><option value="atendimento">Atendimento</option><option value="pos-venda">Pós-venda</option></select></label>
            <label htmlFor="queue-protocol">Código do protocolo<input id="queue-protocol" name="protocolo" defaultValue={protocol.id} maxLength={36} /></label>
          </>}
          active={[
            ...(filters.query ? [{ label: `Busca: ${filters.query}`, removeHref: queueHref({ ...filters, query: "", ref: undefined }) }] : []),
            ...(filters.priority ? [{ label: `Prioridade: ${priorities[filters.priority as keyof typeof priorities] ?? filters.priority}`, removeHref: queueHref({ ...filters, priority: "" }) }] : []),
            ...(protocol.id ? [{ label: "Protocolo informado", removeHref: queueHref({ ...filters, protocolId: undefined, protocolType: undefined }) }] : []),
          ]}
          clearHref={filters.query || filters.priority || protocol.id || filters.status !== "open" ? "/operador/pendencias" : undefined}
          tabs={[["open", "Em aberto"], ["overdue", "Atrasadas"], ["today", "Para hoje"], ["upcoming", "A partir de amanhã"], ["done", "Concluídas"]].map(([value, label]) => ({ label, href: queueHref({ ...filters, status: value }), current: filters.status === value }))} tabsLabel="Prazo e situação" />
      </section>
    <div className="ob-grid queue-grid">
      <section className="ob-card queue-board" id="tarefas-protocolo" aria-labelledby="queue-board-title"><div className="ob-head"><div><h2 id="queue-board-title">Tarefas por prazo</h2>{result && <p>{result.count} {result.count === 1 ? "tarefa" : "tarefas"} no filtro</p>}</div>
          {filters.status !== "done" && items.length > 0 && <form id="queue-bulk" action={completeQueueTasks}>{hidden}<PendingSubmit className="ob-btn is-dark" pendingLabel="Concluindo…">Concluir selecionadas</PendingSubmit></form>}</div>
        <QueueDnd fields={fields} className={`ob-cols queue-cols${filters.status === "done" ? " has-done" : ""}`}>{columns.map((column) => { const cards = items.filter((task) => columnOf(task) === column.key); return <section key={column.key} className="ob-col" data-column={column.key} aria-labelledby={`col-${column.key}`}>
          <header><h3 id={`col-${column.key}`}>{column.title}</h3><span>{cards.length}</span></header>
          {cards.length === 0 ? <p className="ob-ghost">{column.empty}</p> : <ul className="queue-cards">{cards.map((task) => <li key={`${task.id}:${task.updated_at}`} id={`tarefa-${task.id}`} className="queue-card" data-task-id={task.id} data-version={task.updated_at} draggable={task.created_by === user.id && !task.done_at}>
            <div className="queue-card-top">{!task.done_at && <label className="queue-check"><input type="checkbox" name="ids" value={`${task.id}|${task.updated_at}`} form="queue-bulk" /><span className="sr-only">Selecionar para concluir: {task.title}</span></label>}<span>{priorities[task.priority] ?? "Normal"}</span><time dateTime={task.due_at}>{formatDateTime(task.due_at)}</time></div>
            <h4>{task.title}</h4>
            <small>{task.responsible_name} · criada por {task.creator_name}</small>
            <div className="queue-card-links">{taskProtocolHref(task) && <Link href={taskProtocolHref(task)!}>Protocolo</Link>}{task.application_id && <Link href={`/operador/solicitacoes/${task.application_id}`}>Solicitação</Link>}</div>
            <div className="queue-card-actions"><form action={completeQueueTask}>{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><input type="hidden" name="done" value={task.done_at ? "false" : "true"} /><PendingSubmit className="ob-btn is-dark" pendingLabel="Atualizando…">{task.done_at ? "Reabrir" : "Concluir"}</PendingSubmit></form>
              {task.created_by === user.id && !task.done_at && <>
                <form action={moveQueueTask}>{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><PendingSubmit className="ob-btn" name="to" value="1d" pendingLabel="Adiando…">+1 dia</PendingSubmit><PendingSubmit className="ob-btn" name="to" value="segunda" pendingLabel="Adiando…">Segunda</PendingSubmit></form>
                {task.assignee_id && task.assignee_id !== user.id && <form action={claimQueueTask}>{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><PendingSubmit className="ob-btn" pendingLabel="Pegando…">Pegar para mim</PendingSubmit></form>}</>}
              <ModalAction label={`Comentários (${commentsOf(task.id).length})`} title="Comentários da tarefa" subtitle={task.title} triggerClassName="ob-btn"><div className="mt-3 grid gap-4">
                {commentsOf(task.id).length ? <ul className="queue-comments">{commentsOf(task.id).map(comment => <li key={comment.id}><b>{operatorName.get(comment.author_id) ?? "Operador"}</b> <time dateTime={comment.created_at}>{formatDateTime(comment.created_at)}</time><p>{comment.body}</p></li>)}</ul> : <p className="form-microcopy">Ainda não há comentários.</p>}
                <form action={addQueueComment} className="grid gap-3">{hidden}<input type="hidden" name="id" value={task.id} /><div className="form-field"><label htmlFor={`comment-${task.id}`}>Novo comentário</label><textarea id={`comment-${task.id}`} name="body" required maxLength={1000} rows={3} /></div><div><PendingSubmit className="ob-btn is-dark" pendingLabel="Enviando…">Comentar</PendingSubmit></div></form></div></ModalAction>
              {task.created_by === user.id && !task.done_at && result && <ModalAction label="Editar" title="Editar pendência" triggerClassName="ob-btn"><form action={saveQueueTask} className="mt-3 grid gap-4">{hidden}<input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><TaskFields task={task} operators={result.operators} prefix={task.id} /><div><PendingSubmit className="ob-btn is-dark" pendingLabel="Salvando…">Salvar alterações</PendingSubmit></div></form></ModalAction>}
              {task.created_by === user.id && <ConfirmAction action={deleteQueueTask} hidden={{ ...fields, id: task.id, version: task.updated_at }} label="Excluir" warning="A tarefa e os comentários dela serão removidos para todos. Só o autor pode excluir." confirmLabel="Confirmo a exclusão desta tarefa" />}</div>
          </li>)}</ul>}
        </section>; })}</QueueDnd>
        {result && <ListPagination page={filters.page} count={result.count} pageSize={25} href={page => queueHref(filters, page)} label="Páginas da fila de pendências" />}
      </section>
      {result && <section className="ob-card ob-dark queue-new" id="nova-tarefa" aria-labelledby="queue-new-title"><h2 className="ob-dark-title" id="queue-new-title">Nova tarefa</h2><p className="ob-quiet">Defina o que precisa ser feito, o prazo, a prioridade e quem cuida. O responsável é avisado na caixa de entrada no horário.</p><nav className="queue-templates" aria-label="Modelos de tarefa">{Object.entries(templates).map(([key, model]) => <Link key={key} href={`${queueHref(filters)}&modelo=${key}#nova-tarefa`} aria-current={key === modelKey ? "true" : undefined}>{model.label}</Link>)}</nav><form key={modelKey || "blank"} action={saveQueueTask} className="grid gap-3">{hidden}<TaskFields operators={result.operators} prefix="new-task" protocol={protocol} template={template} /><PendingSubmit className="ob-white-btn" pendingLabel="Salvando…">Criar tarefa</PendingSubmit></form></section>}

    </div>
    <details className="ob-card ob-fold">
      <summary>Resumo da equipe</summary>
      <p className="ob-quiet">Para mudar o prazo, arraste a tarefa ou use “+1 dia” e “Segunda”. Concluir atualiza a tarefa. O protocolo continua com sua própria situação.</p>
      <div className="ob-grid queue-metrics">
      {result && kpis.map((kpi, index) => <article key={kpi.label} className={`ob-card queue-kpi-${index}`}><span className="ob-label">{kpi.label}{index === 1 && kpi.value > 0 && <> <span className="ob-dot" role="img" aria-label="há atrasadas" /></>}</span><div className="ob-kpi"><div><span className="ob-big">{kpi.value}</span><small>{kpi.note}</small></div></div></article>)}
      <article className="ob-card queue-unassigned"><span className="ob-label">Sem responsável</span><div className="ob-kpi"><div><span className="ob-big">{dash(team?.unassigned)}</span><small>tarefas abertas criadas por você, sem ninguém atribuído</small></div></div></article>
      <article className="ob-card queue-week-done"><span className="ob-label">Concluídas na semana</span><div className="ob-kpi"><div><span className="ob-big">{dash(team?.done_week)}</span><small>pela equipe, em 7 dias</small></div></div></article>
      <section className="ob-card queue-people" aria-labelledby="queue-people-title"><div className="ob-head"><div><h2 id="queue-people-title">Por responsável</h2><p>Tarefas abertas que você vê (criadas por você ou atribuídas a você), por responsável.</p></div></div>
        {team ? team.by_person.length ? <ul className="ob-bars">{team.by_person.map(person => <li key={person.user_id}><div><span>{person.name}</span><span className="ob-track" role="img" aria-label={`${person.open} abertas, ${person.overdue} atrasadas`}><i style={{ width: `${Math.round((person.open / maxOpen) * 100)}%` }} /></span><b>{person.open}</b></div></li>)}</ul> : <p className="ob-ghost">Nenhuma tarefa aberta criada por você ou atribuída a você.</p> : <p className="ob-ghost">Contadores da equipe indisponíveis no momento (—).</p>}</section>
      </div>
    </details>
  </div>;
}
