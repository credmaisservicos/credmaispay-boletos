import Link from "next/link";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { HEALTH_CHECKS, HEARTBEAT_LIMITS, heartbeatProblems, type Heartbeat } from "@/lib/health";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import "./saude.css";

const TICKS = 12;

/** Routine panel: every scheduled job with how old its last success is against the limit, plus the queues that need a person. */
export default async function OperatorHealthPage() {
  const { client } = await requireOperator();
  const [{ data: beats, error: beatsError }, { data: checks, error: checksError }, { data: failures }, { count: storesWithoutAccount }] = await Promise.all([
    client.from("system_heartbeats").select("job, last_run_at, last_ok_at, last_error, details"),
    client.rpc("system_health"),
    client.from("system_heartbeat_failures").select("id, job, error, created_at").order("id", { ascending: false }).limit(30),
    client.from("stores").select("id", { count: "exact", head: true }).eq("active", true).is("payout_method", null),
  ]);
  const heartbeats = ((beats ?? []) as Heartbeat[]);
  const byJob = new Map(heartbeats.map((beat) => [beat.job, beat]));
  // Read once per request: this page is dynamic and shows the state at the time of the visit.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const problems = new Map(heartbeatProblems(heartbeats, now).map((item) => [item.job, item.problem]));
  const queues = ((checks ?? []) as { check_key: string; item_count: number }[]).map((row) => ({ ...row, count: Number(row.item_count), meta: HEALTH_CHECKS[row.check_key] }));
  const offsiteMissing = String(byJob.get("backup")?.details?.info ?? "").includes("offsite=not_configured");
  const attention = queues.filter((row) => row.count > 0 && row.meta?.alert).length + [...problems.keys()].filter((job) => job !== "repasses" || byJob.has("repasses")).length + (storesWithoutAccount ? 1 : 0) + (offsiteMissing ? 1 : 0);
  const alert = byJob.get("alerta");
  const jobs = Object.entries(HEARTBEAT_LIMITS);
  const inOrder = jobs.filter(([job, limit]) => !problems.get(job) && (byJob.has(job) || !limit.optional)).length;

  return <div className="page-content ob-page">
    {/* The panel looks again every minute: the dot stays on while the page is watching. */}
    <AutoRefresh seconds={60} />
    <header className="ob-hello"><div><p>Sistema</p><h1>Saúde do sistema</h1></div>
      <div className="ob-acts"><Link className="ob-btn" href="/operador/entregas" prefetch={false}>Entregas e recuperação</Link>
        <Link className="ob-btn is-dark" href="/operador/saude" prefetch={false}><span className="ob-btn-icon"><RefreshCw size={14} aria-hidden="true" /></span>Atualizar agora</Link></div></header>
    <p className="ob-quiet"><span className="om-live" aria-hidden="true" /> Ao vivo, verificado em {formatDateTime(new Date(now).toISOString())}. Rotinas atrasadas ou com falha e filas marcadas como alerta geram e-mail aos operadores, no máximo a cada 6 horas; as demais são só informativas.</p>
    {(beatsError || checksError) && <ErrorNote retry>Não foi possível carregar a saúde do sistema.</ErrorNote>}
    {offsiteMissing && <div className="info-banner" role="status">O backup está no servidor. Falta configurar uma cópia externa para proteção em caso de perda do VPS.</div>}

    <div className="ob-grid sd-top">
      <section className="ob-card ob-dark" aria-label="Resumo"><div className="ob-head"><h2>{attention ? "Pontos de atenção" : "Tudo em ordem"}</h2></div>
        <div className="ob-kpi"><div><strong className={`ob-big${attention ? " sd-bad" : ""}`}><CountUp value={attention} /></strong><small>{attention ? "Veja os destaques abaixo." : "Nenhuma rotina atrasada e nenhuma fila parada."}</small></div></div></section>
      <section className="ob-card"><div className="ob-head"><h2>Rotinas em dia</h2></div>
        <div className="ob-kpi"><div><strong className="ob-big"><CountUp value={inOrder} /> <span className="ob-label">de {jobs.length}</span></strong><small>com sucesso dentro do limite</small></div></div></section>
      <section className="ob-card"><div className="ob-head"><h2>Último aviso por e-mail</h2></div>
        <p className="sd-sent">{typeof alert?.details?.sent_at === "string" ? formatDateTime(alert.details.sent_at) : "Nenhum enviado"}</p><p className="ob-quiet">Vai para os e-mails dos operadores ativos.</p></section>
    </div>

    <section className="ob-card" aria-labelledby="sd-routines">
      <div className="ob-head"><div><h2 id="sd-routines">Rotinas automáticas</h2><p>Os traços mostram a idade do último sucesso diante do limite: quanto mais cheios, mais perto de atrasar.</p></div></div>
      <ul className="sd-grid">{jobs.map(([job, limit]) => {
        const beat = byJob.get(job);
        const problem = problems.get(job);
        const waiting = !beat && limit.optional;
        const age = beat?.last_ok_at ? (now - Date.parse(beat.last_ok_at)) / 60_000 / limit.maxAgeMinutes : null;
        const on = problem || age === null ? TICKS : Math.min(TICKS, Math.max(1, Math.ceil(age * TICKS)));
        const info = beat?.details && typeof beat.details === "object" ? Object.entries(beat.details).filter(([, value]) => value !== null && value !== "").map(([key, value]) => `${key}: ${String(value)}`).join(" · ") : "";
        return <li key={job} className={`sd-tile ${waiting ? "is-waiting" : problem ? "is-bad" : "is-ok"}`}>
          <div className="sd-head"><i aria-hidden="true" /><strong>{limit.label}</strong></div>
          <span className="sd-state">{waiting ? "Aguardando configuração" : problem ?? "Em dia"}</span>
          <span className="ob-ticks" aria-hidden="true">{Array.from({ length: TICKS }, (_, index) => <i key={index} className={!waiting && index < on ? "is-on" : undefined} />)}</span>
          <dl><div><dt>Última execução</dt><dd>{beat ? formatDateTime(beat.last_run_at) : "—"}</dd></div><div><dt>Último sucesso</dt><dd>{beat?.last_ok_at ? formatDateTime(beat.last_ok_at) : "—"}</dd></div></dl>
          <small>Esperado a cada {limit.maxAgeMinutes >= 60 ? `${Math.round(limit.maxAgeMinutes / 60)} h` : `${limit.maxAgeMinutes} min`}</small>
          {info && <details className="sd-info"><summary>Detalhes técnicos</summary><small>{info.slice(0, 300)}</small></details>}
        </li>;
      })}</ul>
    </section>

    <div className="ob-grid sd-bottom">
      <section className="ob-card" aria-labelledby="sd-queues"><div className="ob-head"><div><h2 id="sd-queues">Filas que precisam de atenção</h2><p>Contagem atual</p></div></div>
        <ul className="ob-list">{Boolean(storesWithoutAccount) && <li><Link href="/operador/lojas?filtro=incompleto"><span className="ob-txt"><strong>Lojas ativas sem conta de recebimento: {storesWithoutAccount}</strong><small>As antecipações dessas lojas ficam travadas até o cadastro da conta.</small></span><span className="ob-arrow" aria-hidden="true">→</span></Link></li>}
          {queues.map((row) => <li key={row.check_key}>{row.count > 0 && row.meta ? <Link href={row.meta.href}><span className="ob-txt"><strong>{row.meta.label}: {row.count}</strong><small>{row.meta.action}{!row.meta.alert ? " · informativo" : ""}</small></span><span className="ob-arrow" aria-hidden="true">→</span></Link>
            : <div><span className="ob-txt"><strong>{row.meta?.label ?? row.check_key}: {row.count}</strong><small>Nada pendente</small></span><CheckCircle2 size={16} aria-hidden="true" /></div>}</li>)}</ul>
        {queues.length === 0 && !storesWithoutAccount && <p className="ob-ghost">Nenhuma fila para mostrar agora.</p>}
      </section>
      <section className="ob-card" aria-labelledby="sd-failures"><div className="ob-head"><div><h2 id="sd-failures">Histórico de falhas</h2><p>Últimas 30 falhas registradas pelas rotinas</p></div><span className="ob-label">{(failures ?? []).length}</span></div>
        {(failures ?? []).length === 0 ? <p className="ob-ghost">Nenhuma falha registrada. Quando uma rotina falhar, o erro aparece aqui com data e hora.</p> : <ol className="timeline sd-failures">{(failures ?? []).map((row) => <li key={row.id}><strong>{HEARTBEAT_LIMITS[row.job]?.label ?? (row.job === "app" ? "Erro no servidor" : row.job)}</strong><small>{formatDateTime(row.created_at)}</small><span>{row.error ?? "erro não informado"}</span></li>)}</ol>}
      </section>
    </div>
  </div>;
}
