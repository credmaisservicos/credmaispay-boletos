import Link from "next/link";
import { TaskCard } from "@/components/operator/task-card";
import { TaskQuickAdd } from "@/components/operator/task-quick-add";
import { ErrorNote, FilterChips } from "@/components/ui";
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
  const { count: doneWeek } = await client.from("operator_tasks").select("id", { count: "exact", head: true }).eq("created_by", user.id).gte("done_at", new Date(now - 7 * 86_400_000).toISOString());
  const dayKey = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(ms));
  const week = Array.from({ length: 7 }, (_, index) => { const ms = now + index * 86_400_000; return { key: dayKey(ms), weekday: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(new Date(ms)).replace(".", ""), date: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit" }).format(new Date(ms)), label: index === 0 ? "Hoje" : index === 1 ? "Amanhã" : new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "short" }).format(new Date(ms)) }; });
  const lastDay = week[6].key;
  const late = done ? [] : tasks.filter((task) => Date.parse(task.due_at) <= now);
  const groups = done ? [{ key: "feitos", label: "Concluídos", tasks }] : [
    { key: "atrasados", label: "Atrasados", tasks: late },
    ...week.map((day) => ({ key: day.key, label: day.label, tasks: tasks.filter((task) => Date.parse(task.due_at) > now && dayKey(Date.parse(task.due_at)) === day.key) })),
    { key: "depois", label: "Mais adiante", tasks: tasks.filter((task) => Date.parse(task.due_at) > now && dayKey(Date.parse(task.due_at)) > lastDay) },
  ];
  const card = (task: Task) => <TaskCard key={`${task.id}:${task.updated_at}`} task={{ ...task, dueLocal: brDateTime(task.due_at), dueLabel: formatDateTime(task.due_at), doneLabel: task.done_at ? formatDateTime(task.done_at) : null, overdue: !task.done_at && Date.parse(task.due_at) <= now }} />;

  return <div className="page-content reminders-page">
    <div className="page-heading"><div><p className="eyebrow">Hoje</p><h1>Meus lembretes</h1><p>Sua agenda de retornos, ligações e acompanhamentos. No horário marcado, você recebe um aviso na caixa de entrada.</p></div><Link className="button-secondary" href="/operador/pendencias">Tarefas da equipe</Link></div>
    {params.tarefa && <div className="info-banner" role="status">Lembrete criado.</div>}
    {params.editada && <div className="info-banner" role="status">Lembrete atualizado.</div>}
    {params.feita && <div className="info-banner reminders-feedback" role="status"><span>Lembrete concluído.</span><Link className="button-secondary" href="/operador/tarefas?filtro=feitas">Ver concluídos</Link></div>}
    {params.reaberta && <div className="info-banner" role="status">Lembrete reaberto. Ele voltou para a agenda e receberá um novo aviso no horário agendado.</div>}
    {params.excluida && <div className="info-banner" role="status">Lembrete excluído.</div>}
    {params.erro && <ErrorNote>{params.erro === "editar" ? "Não foi possível salvar o lembrete. Informe o que fazer (2 a 200 caracteres) e quando." : params.erro === "salvar" || params.erro === "excluir" ? "Não foi possível alterar este lembrete. Atualize a página e tente de novo; só quem criou o lembrete pode mudá-lo." : "Não foi possível criar o lembrete. Informe o que fazer e quando."}</ErrorNote>}
    {!done && <nav className="agenda-strip" aria-label="Próximos dias">
      <a href="#dia-atrasados" className={`agenda-day is-late${late.length ? "" : " is-zero"}`}><small>Atrasados</small><strong>{late.length}</strong><span>{late.length ? "resolva primeiro" : "nenhum"}</span></a>
      {week.map((day, index) => { const count = groups.find((group) => group.key === day.key)?.tasks.length ?? 0; return <a key={day.key} href={`#dia-${day.key}`} className={`agenda-day${index === 0 ? " is-today" : ""}${count ? "" : " is-zero"}`}><small>{day.weekday}</small><strong>{day.date}</strong><span>{count ? `${count} lembrete(s)` : "livre"}</span><i aria-hidden="true">{Array.from({ length: Math.min(count, 5) }, (_, dot) => <b key={dot} />)}</i></a>; })}
    </nav>}
    <div className="work-layout">
      <div className="agenda">
        <FilterChips active={done ? "feitas" : "abertas"} items={[{ key: "abertas", label: "Agenda", href: "/operador/tarefas" }, { key: "feitas", label: "Concluídos", href: "/operador/tarefas?filtro=feitas" }]} />
        {error && <ErrorNote retry>Não foi possível carregar os lembretes.</ErrorNote>}
        {!error && groups.map((group) => <section key={group.key} id={`dia-${group.key}`} className={`agenda-group${group.key === "atrasados" ? " is-late" : ""}`} aria-labelledby={`g-${group.key}`}>
          <div className="agenda-group-head"><h2 id={`g-${group.key}`}>{group.label}</h2><span>{group.tasks.length}</span></div>
          {group.tasks.length === 0 ? <p className="agenda-free">{group.key === "atrasados" ? "Nada atrasado." : group.key === "depois" ? "Nada agendado depois desta semana." : done ? "Os lembretes que você concluir aparecem aqui." : "Livre."}</p> : <ul className="reminders-list">{group.tasks.map(card)}</ul>}
        </section>)}
        {tasks.length === 300 && <p className="form-microcopy">Mostrando os 300 {done ? "concluídos mais recentes" : "lembretes mais próximos"}.</p>}
      </div>
      <aside className="work-rail" aria-label="Novo lembrete e resumo">
        <section className="panel"><h2>Novo lembrete</h2><p className="form-microcopy">Anote o retorno ou a ligação e o horário. O aviso chega na sua caixa de entrada.</p><TaskQuickAdd key={params.erro === "tarefa" ? "error" : "create"} back="/operador/tarefas" initialOpen /></section>
        <section className="panel"><h2>Sua semana</h2><dl className="inbox-facts">
          <div><dt>Na agenda</dt><dd>{done ? "—" : tasks.length}</dd></div>
          <div><dt>Atrasados</dt><dd className={overdueCount ? "is-hot" : undefined}>{overdueCount}</dd></div>
          <div><dt>Hoje</dt><dd>{groups.find((group) => group.key === week[0].key)?.tasks.length ?? 0}</dd></div>
          <div><dt>Concluídos em 7 dias</dt><dd>{doneWeek ?? 0}</dd></div>
        </dl></section>
      </aside>
    </div>
  </div>;
}
