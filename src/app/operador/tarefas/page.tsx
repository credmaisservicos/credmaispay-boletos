import Link from "next/link";
import { OperatorRelatedNav } from "@/components/operator/related-nav";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TaskCard } from "@/components/operator/task-card";
import { TaskQuickAdd } from "@/components/operator/task-quick-add";
import { ErrorNote } from "@/components/ui";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDateTime } from "@/lib/ui/labels";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import "./reminders.css";

type Task = { id: string; title: string; due_at: string; application_id: string | null; done_at: string | null; updated_at: string; customer_request_id:string|null; aftersale_event_id:string|null; repeat_rule: string | null; store_id: string | null; customer_id: string | null };
const nowIso = () => new Date().toISOString();
/** "yyyy-mm-ddThh:mm" in Brazil time, for the datetime-local input. */
const brDateTime = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(iso)).replace(" ", "T");

/** Personal reminders: follow-ups and calls on a given day (notified when due). */
export default async function TasksPage({ searchParams }: { searchParams: Promise<{ filtro?: string; tarefa?: string; editada?: string; feita?: string; reaberta?: string; excluida?: string; erro?: string; repetido?: string; repetir?: string }> }) {
  const { client, membership, user } = await requireOperator();
  const canReadCpf = operatorCan(membership.operator_role, "credit");
  const canOpenFinanceFile = operatorCan(membership.operator_role, "finance");
  const params = await searchParams;
  const done = params.filtro === "feitas";
  const select = "id, title, due_at, application_id, done_at, updated_at, customer_request_id, aftersale_event_id, repeat_rule, store_id, customer_id";
  // The generated types do not know repeat_rule, store_id and customer_id yet.
  const loose = client as unknown as SupabaseClient;
  const reminders = loose.from("operator_tasks").select(select).eq("created_by", user.id);
  const [{ data, error }, { data: storeRows, error: storesError }] = await Promise.all([
    done
      ? reminders.not("done_at", "is", null).order("done_at", { ascending: false }).limit(300)
      : reminders.is("done_at", null).order("due_at").limit(300),
    loadOperatorStoreOptions(client, "active"),
  ]);
  const visibleTasks = (data ?? []) as Task[];
  const tasks = done ? [] : visibleTasks;
  const now = Date.parse(nowIso());
  const stores = storeRows ?? [];
  const customerIds = [...new Set(visibleTasks.map((task) => task.customer_id).filter((value): value is string => Boolean(value)))];
  const { data: customerRows } = canReadCpf && customerIds.length ? await client.from("customers").select("id, cpf").in("id", customerIds) : { data: [] };
  const cpfOf = new Map((customerRows ?? []).map((row) => [row.id, row.cpf]));
  const customerHref = (id: string | null) => {
    if (!id) return null;
    if (canReadCpf) {
      const cpf = cpfOf.get(id);
      return cpf ? cpfHref(cpf) : null;
    }
    return canOpenFinanceFile ? `/operador/cpf/r/${id}` : null;
  };
  const dayKey = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(ms));
  const week = Array.from({ length: 7 }, (_, index) => { const ms = now + index * 86_400_000; return { key: dayKey(ms), weekday: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(new Date(ms)).replace(".", ""), date: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit" }).format(new Date(ms)), label: index === 0 ? "Hoje" : index === 1 ? "Amanhã" : new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "short" }).format(new Date(ms)) }; });
  const lastDay = week[6].key;
  const late = tasks.filter((task) => Date.parse(task.due_at) <= now);
  const upcoming = tasks.filter((task) => Date.parse(task.due_at) > now);
  const byDay = (key: string) => upcoming.filter((task) => dayKey(Date.parse(task.due_at)) === key);
  const today = byDay(week[0].key);
  const next = [
    ...week.slice(1).map((day) => ({ key: day.key, label: day.label, tasks: byDay(day.key) })),
    { key: "depois", label: "Mais adiante", tasks: upcoming.filter((task) => dayKey(Date.parse(task.due_at)) > lastDay) },
  ].filter((group) => group.tasks.length);
  const card = (task: Task) => <TaskCard key={`${task.id}:${task.updated_at}`} stores={stores} task={{ ...task, customerHref: customerHref(task.customer_id), dueLocal: brDateTime(task.due_at), dueLabel: formatDateTime(task.due_at), doneLabel: task.done_at ? formatDateTime(task.done_at) : null, overdue: !task.done_at && Date.parse(task.due_at) <= now }} />;
  const list = (items: Task[]) => <ul className="reminders-list">{items.map(card)}</ul>;

  return <div className="page-content ob-page reminders-page">
    <div className="ob-hello"><div><h1>Meus lembretes</h1></div>
      <div className="ob-acts"><nav className="ob-chips" aria-label="Filtros"><Link className="ob-chip" href="/operador/tarefas" aria-current={done ? undefined : "page"}>Agenda</Link><Link className="ob-chip" href="/operador/tarefas?filtro=feitas" aria-current={done ? "page" : undefined}>Concluídos</Link></nav></div></div>
    <OperatorRelatedNav current="tarefas" />
    {params.tarefa && <div className="info-banner" role="status">Lembrete criado.</div>}
    {params.editada && <div className="info-banner" role="status">Lembrete atualizado.</div>}
    {params.feita && <div className="info-banner reminders-feedback" role="status"><span>Lembrete concluído.{params.repetido && <> O próximo já foi criado. <Link className="table-link" href="/operador/tarefas#rem-next-title">Consultar a agenda</Link></>}{params.repetir && " Não foi possível criar o próximo da repetição."}</span><Link className="button-secondary" href="/operador/tarefas?filtro=feitas">Ver concluídos</Link></div>}
    {params.reaberta && <div className="info-banner" role="status">Lembrete reaberto. Ele voltou para a agenda e receberá um novo aviso no horário agendado.</div>}
    {params.excluida && <div className="info-banner" role="status">Lembrete excluído.</div>}
    {params.erro && <ErrorNote>{params.erro === "editar" ? "Não foi possível salvar o lembrete. Informe o que fazer (2 a 200 caracteres) e quando." : params.erro === "cpf" ? "Não encontramos um cliente com este CPF. Confira o número ou deixe o campo em branco." : params.erro === "salvar" || params.erro === "excluir" ? "Não foi possível alterar este lembrete. Atualize a página e tente de novo; só quem criou o lembrete pode mudá-lo." : "Não foi possível criar o lembrete. Informe o que fazer e quando."}</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os lembretes.</ErrorNote>}
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    {!done && <section className="ob-card rem-new" aria-label="Criar lembrete">
      <TaskQuickAdd key={params.erro ?? "create"} back="/operador/tarefas" initialOpen={params.erro === "tarefa" || params.erro === "cpf"} stores={stores} />
    </section>}
    {done ? <section className="ob-card" aria-labelledby="rem-done-title"><div className="ob-head"><h2 id="rem-done-title">Concluídos</h2><span className="ob-chip">{visibleTasks.length}</span></div>
        {visibleTasks.length ? list(visibleTasks) : <p className="ob-ghost">Os lembretes que você concluir aparecem aqui, com a data da conclusão, e podem ser reabertos.</p>}
        {visibleTasks.length === 300 && <p className="form-microcopy">Mostrando os 300 concluídos mais recentes.</p>}</section> : <>
      <div className="reminders-grid">
        <section className="ob-card" aria-labelledby="rem-now-title">
          <div className="ob-head"><h2 id="rem-now-title">Lembretes pendentes</h2></div>
          {late.length > 0 && <div className="rem-group" id="dia-atrasados"><div className="ob-head"><h3>Vencidos</h3><span className="ob-chip">{late.length}</span></div>{list(late)}</div>}
          <div className="rem-group" id={'dia-' + week[0].key}>
            <div className="ob-head"><h3>Hoje</h3><span className="ob-chip">{today.length}</span></div>
            {today.length ? list(today) : <p className="ob-ghost">Nenhum lembrete para hoje.</p>}
          </div>
        </section>
        <section className="ob-card" aria-labelledby="rem-next-title"><div className="ob-head"><h2 id="rem-next-title">Próximos dias</h2></div>
          {next.length ? next.map((group) => <div key={group.key} id={`dia-${group.key}`} className="rem-group"><div className="ob-head"><h3>{group.label}</h3><span className="ob-chip">{group.tasks.length}</span></div>{list(group.tasks)}</div>) : <p className="ob-ghost">Nenhum lembrete agendado depois de hoje.</p>}
          {tasks.length === 300 && <p className="form-microcopy">Mostrando os 300 lembretes mais próximos.</p>}</section>
      </div>
      <details className="ob-card ob-fold rem-week">
        <summary className="disclosure-button">Calendário da semana</summary>
        <ol className="ob-week" aria-label="Próximos 7 dias">{week.map((day, index) => { const count = byDay(day.key).length; const inner = <><span>{day.weekday}</span><b>{count}</b><span>{day.date}</span></>; return <li key={day.key} className={index === 0 ? "is-today" : undefined} aria-current={index === 0 ? "date" : undefined}>{count > 0 ? <a href={`#dia-${day.key}`}>{inner}</a> : <div>{inner}</div>}</li>; })}</ol>
      </details>
    </>}
  </div>;
}
