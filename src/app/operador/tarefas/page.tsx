import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TaskCard } from "@/components/operator/task-card";
import { TaskQuickAdd } from "@/components/operator/task-quick-add";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import "./reminders.css";

type Task = { id: string; title: string; due_at: string; application_id: string | null; done_at: string | null; updated_at: string; customer_request_id:string|null; aftersale_event_id:string|null; repeat_rule: string | null; store_id: string | null; customer_id: string | null };
const nowIso = () => new Date().toISOString();
/** "yyyy-mm-ddThh:mm" in Brazil time, for the datetime-local input. */
const brDateTime = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(iso)).replace(" ", "T");

/** Personal reminders: follow-ups and calls on a given day (notified when due). */
export default async function TasksPage({ searchParams }: { searchParams: Promise<{ filtro?: string; tarefa?: string; editada?: string; feita?: string; reaberta?: string; excluida?: string; erro?: string; repetido?: string; repetir?: string }> }) {
  const { client, user } = await requireOperator();
  const params = await searchParams;
  const done = params.filtro === "feitas";
  const select = "id, title, due_at, application_id, done_at, updated_at, customer_request_id, aftersale_event_id, repeat_rule, store_id, customer_id";
  // The generated types do not know repeat_rule, store_id and customer_id yet.
  const loose = client as unknown as SupabaseClient;
  // The week strip and the numbers always come from the open reminders, even while the done list is shown.
  const { data, error: openError } = await loose.from("operator_tasks").select(select).eq("created_by", user.id).is("done_at", null).order("due_at").limit(300);
  const doneResult = done ? await loose.from("operator_tasks").select(select).eq("created_by", user.id).not("done_at", "is", null).order("done_at", { ascending: false }).limit(300) : null;
  const error = done ? doneResult?.error : openError;
  const tasks = (data ?? []) as Task[];
  const doneTasks = (doneResult?.data ?? []) as Task[];
  const now = Date.parse(nowIso());
  const { data: storeRows } = await client.from("stores").select("id, name").eq("active", true).order("name").limit(500);
  const stores = storeRows ?? [];
  // The customer link opens the customer file, which is addressed by CPF.
  const customerIds = [...new Set([...tasks, ...doneTasks].map((task) => task.customer_id).filter((value): value is string => Boolean(value)))];
  const { data: customerRows } = customerIds.length ? await client.from("customers").select("id, cpf").in("id", customerIds) : { data: [] };
  const cpfOf = new Map((customerRows ?? []).map((row) => [row.id, row.cpf]));
  const { count: doneWeek } = await client.from("operator_tasks").select("id", { count: "exact", head: true }).eq("created_by", user.id).gte("done_at", new Date(now - 7 * 86_400_000).toISOString());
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
  const doneShare = doneWeek ? Math.round((doneWeek / (doneWeek + tasks.length)) * 100) : 0;
  const card = (task: Task) => <TaskCard key={`${task.id}:${task.updated_at}`} stores={stores} task={{ ...task, customerHref: task.customer_id && cpfOf.get(task.customer_id) ? cpfHref(cpfOf.get(task.customer_id)) : null, dueLocal: brDateTime(task.due_at), dueLabel: formatDateTime(task.due_at), doneLabel: task.done_at ? formatDateTime(task.done_at) : null, overdue: !task.done_at && Date.parse(task.due_at) <= now }} />;
  const list = (items: Task[]) => <ul className="reminders-list">{items.map(card)}</ul>;

  return <div className="page-content ob-page reminders-page">
    <div className="ob-hello"><div><p>Só seus. No horário marcado, o aviso chega na caixa de entrada.</p><h1>Meus lembretes</h1></div>
      <div className="ob-acts"><nav className="ob-chips" aria-label="Filtros"><Link className="ob-chip" href="/operador/tarefas" aria-current={done ? undefined : "page"}>Agenda</Link><Link className="ob-chip" href="/operador/tarefas?filtro=feitas" aria-current={done ? "page" : undefined}>Concluídos</Link></nav>
        <Link className="ob-btn" href="/operador/pendencias">Tarefas da equipe</Link></div></div>
    {params.tarefa && <div className="info-banner" role="status">Lembrete criado.</div>}
    {params.editada && <div className="info-banner" role="status">Lembrete atualizado.</div>}
    {params.feita && <div className="info-banner reminders-feedback" role="status"><span>Lembrete concluído.{params.repetido && " O próximo já foi criado."}{params.repetir && " Não foi possível criar o próximo da repetição."}</span><Link className="button-secondary" href="/operador/tarefas?filtro=feitas">Ver concluídos</Link></div>}
    {params.reaberta && <div className="info-banner" role="status">Lembrete reaberto. Ele voltou para a agenda e receberá um novo aviso no horário agendado.</div>}
    {params.excluida && <div className="info-banner" role="status">Lembrete excluído.</div>}
    {params.erro && <ErrorNote>{params.erro === "editar" ? "Não foi possível salvar o lembrete. Informe o que fazer (2 a 200 caracteres) e quando." : params.erro === "cpf" ? "Não encontramos um cliente com este CPF. Confira o número ou deixe o campo em branco." : params.erro === "salvar" || params.erro === "excluir" ? "Não foi possível alterar este lembrete. Atualize a página e tente de novo; só quem criou o lembrete pode mudá-lo." : "Não foi possível criar o lembrete. Informe o que fazer e quando."}</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os lembretes.</ErrorNote>}
    <div className={`ob-grid reminders-grid${done ? " is-done" : ""}`}>
      <section className="ob-card rem-week" aria-labelledby="rem-week-title"><div className="ob-head"><div><h2 id="rem-week-title">Sua semana</h2><p>Lembretes abertos por dia. Toque num dia com lembretes para ir até ele.</p></div></div>
        <ol className="ob-week" aria-label="Próximos 7 dias">{week.map((day, index) => { const count = byDay(day.key).length; const inner = <><span>{day.weekday}</span><b>{count}</b><span>{day.date}</span></>; return <li key={day.key} className={index === 0 ? "is-today" : undefined} aria-current={index === 0 ? "date" : undefined}>{count && !done ? <a href={`#dia-${day.key}`}>{inner}</a> : <div>{inner}</div>}</li>; })}</ol></section>
      <article className="ob-card rem-today"><span className="ob-label">Para hoje</span><div className="ob-kpi"><div><span className="ob-big">{today.length}</span><small>{late.length ? `${late.length} vencido(s)` : "nenhum vencido"}</small></div></div></article>
      <section className="ob-card ob-dark rem-new" aria-labelledby="rem-new-title"><h2 className="ob-dark-title" id="rem-new-title">Lembrar de…</h2><p className="ob-quiet">Anote o retorno ou a ligação e o horário. O aviso chega na sua caixa de entrada.</p><TaskQuickAdd key={params.erro === "tarefa" ? "error" : "create"} back="/operador/tarefas" initialOpen stores={stores} /></section>
      {done ? <section className="ob-card rem-list" aria-labelledby="rem-done-title"><div className="ob-head"><h2 id="rem-done-title">Concluídos</h2><span className="ob-chip">{doneTasks.length}</span></div>
        {doneTasks.length ? list(doneTasks) : <p className="ob-ghost">Os lembretes que você concluir aparecem aqui, com a data da conclusão, e podem ser reabertos.</p>}
        {doneTasks.length === 300 && <p className="form-microcopy">Mostrando os 300 concluídos mais recentes.</p>}</section>
      : <>
        <section className="ob-card rem-now" aria-labelledby="rem-now-title"><div className="ob-head"><h2 id="rem-now-title">Hoje</h2><span className="ob-chip">{today.length}</span></div>
          <div id={`dia-${week[0].key}`}>{today.length ? list(today) : <p className="ob-ghost">Nada para hoje. Crie um lembrete ao lado ou a partir de uma solicitação.</p>}</div>
          <div className="ob-head" id="dia-atrasados"><h3>Vencidos</h3><span className="ob-chip">{late.length}</span></div>
          {late.length ? list(late) : <p className="ob-ghost">Nenhum lembrete vencido.</p>}</section>
        <section className="ob-card rem-next" aria-labelledby="rem-next-title"><div className="ob-head"><h2 id="rem-next-title">Próximos dias</h2></div>
          {next.length ? next.map((group) => <div key={group.key} id={`dia-${group.key}`} className="rem-group"><div className="ob-head"><h3>{group.label}</h3><span className="ob-chip">{group.tasks.length}</span></div>{list(group.tasks)}</div>) : <p className="ob-ghost">Nenhum lembrete agendado depois de hoje.</p>}
          {tasks.length === 300 && <p className="form-microcopy">Mostrando os 300 lembretes mais próximos.</p>}</section>
      </>}
      <article className="ob-card rem-late"><span className="ob-label">Vencidos{late.length > 0 && <> <span className="ob-dot" role="img" aria-label="há vencidos" /></>}</span><div className="ob-kpi"><div><span className="ob-big">{late.length}</span><small>{late.length ? "resolva primeiro" : "nenhum pendente"}</small></div></div></article>
      <article className="ob-card rem-open"><span className="ob-label">Na agenda</span><div className="ob-kpi"><div><span className="ob-big">{tasks.length}</span><small>lembretes abertos</small></div></div></article>
      <section className="ob-card rem-ring" aria-labelledby="rem-ring-title"><h2 id="rem-ring-title">Concluídos</h2><div className="ob-ring" style={{ "--v": doneShare } as React.CSSProperties}><span>{doneWeek ?? 0}<small>em 7 dias</small></span></div></section>
      <section className="ob-card rem-hist" aria-labelledby="rem-hist-title"><h2 id="rem-hist-title">Histórico</h2><p className="ob-quiet">Os concluídos ficam salvos para consulta e podem ser reabertos.</p><Link className="ob-chip" href="/operador/tarefas?filtro=feitas">Ver concluídos</Link></section>
    </div>
  </div>;
}
