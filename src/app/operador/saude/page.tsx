import Link from "next/link";
import { Activity, AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { HEALTH_CHECKS, HEARTBEAT_LIMITS, heartbeatProblems, type Heartbeat } from "@/lib/health";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";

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

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Sistema</p><h1>Saúde do sistema</h1><p>Rotinas automáticas, backup e filas que precisam de uma pessoa. Problemas geram aviso por e-mail aos operadores, no máximo a cada 6 horas.</p></div>
      <div className="inline-actions"><span className={`status-pill ${attention ? "status-declined" : "status-approved"}`}>{attention ? `${attention} ponto(s) de atenção` : "Tudo em ordem"}</span>
        <Link className="button-secondary" href="/operador/entregas" prefetch={false}>Entregas e recuperação</Link>
        <Link className="button-secondary" href="/operador/saude" prefetch={false}><RefreshCw size={14} /> Atualizar</Link></div></div>
    <p className="health-checked">Verificado em {formatDateTime(new Date(now).toISOString())}. Rotinas atrasadas ou com falha e filas marcadas como alerta geram e-mail; as demais são só informativas.</p>
    {(beatsError || checksError) && <ErrorNote retry>Não foi possível carregar a saúde do sistema.</ErrorNote>}
    {offsiteMissing && <div className="info-banner" role="status">O backup está no servidor. Falta configurar uma cópia externa para proteção em caso de perda do VPS.</div>}

    <section className="panel">
      <div className="panel-header"><div><h2>Rotinas automáticas</h2><p>Última execução e último sucesso de cada rotina</p></div><Activity size={16} className="text-muted" /></div>
      <ul className="routine-grid">{Object.entries(HEARTBEAT_LIMITS).map(([job, limit]) => {
        const beat = byJob.get(job);
        const problem = problems.get(job);
        const waiting = !beat && limit.optional;
        const info = beat?.details && typeof beat.details === "object" ? Object.entries(beat.details).filter(([, value]) => value !== null && value !== "").map(([key, value]) => `${key}: ${String(value)}`).join(" · ") : "";
        return <li key={job} className={`routine-tile ${waiting ? "is-waiting" : problem ? "is-bad" : "is-ok"}`}>
          <div className="routine-head"><i aria-hidden="true" /><strong>{limit.label}</strong></div>
          <span className="routine-state">{waiting ? "Aguardando configuração" : problem ?? "Em dia"}</span>
          <dl><div><dt>Última execução</dt><dd>{beat ? formatDateTime(beat.last_run_at) : "—"}</dd></div><div><dt>Último sucesso</dt><dd>{beat?.last_ok_at ? formatDateTime(beat.last_ok_at) : "—"}</dd></div></dl>
          <small>Esperado a cada {limit.maxAgeMinutes >= 60 ? `${Math.round(limit.maxAgeMinutes / 60)} h` : `${limit.maxAgeMinutes} min`}</small>
          {info && <details className="routine-info"><summary>Detalhes técnicos</summary><small>{info.slice(0, 300)}</small></details>}
        </li>;
      })}</ul>
    </section>

    <section className="panel">
      <div className="panel-header"><div><h2>Filas que precisam de atenção</h2><p>Contagem atual</p></div><AlertTriangle size={16} className="text-muted" /></div>
      <ul className="action-list">{Boolean(storesWithoutAccount) && <li className="action-item is-info">
        <div className="min-w-0"><strong>Lojas ativas sem conta de recebimento: {storesWithoutAccount}</strong><small>As antecipações dessas lojas ficam travadas até o cadastro da conta.</small></div>
        <Link href="/operador/lojas?filtro=incompleto" className="button-secondary shrink-0">Abrir</Link>
      </li>}{queues.map((row) => <li key={row.check_key} className={`action-item ${row.count > 0 && row.meta?.alert ? "is-info" : "is-approved"}`}>
        <div className="min-w-0"><strong>{row.meta?.label ?? row.check_key}: {row.count}</strong><small>{row.count > 0 ? row.meta?.action : "Nada pendente"}{row.meta && !row.meta.alert ? " · informativo" : ""}</small></div>
        {row.count > 0 && row.meta && <Link href={row.meta.href} className="button-secondary shrink-0">Abrir</Link>}
        {row.count === 0 && <CheckCircle2 size={16} className="text-muted" />}
      </li>)}</ul>
    </section>
    <section className="panel">
      <div className="panel-header"><div><h2>Histórico de falhas</h2><p>Últimas 30 falhas registradas pelas rotinas</p></div><span className="count-pill">{(failures ?? []).length}</span></div>
      {(failures ?? []).length === 0 ? <p className="empty-state">Nenhuma falha registrada. Quando uma rotina falhar, o erro aparece aqui com data e hora.</p> : <ol className="timeline px-4 pb-4">{(failures ?? []).map((row) => <li key={row.id}><strong>{HEARTBEAT_LIMITS[row.job]?.label ?? (row.job === "app" ? "Erro no servidor" : row.job)}</strong><small>{formatDateTime(row.created_at)}</small><span>{row.error ?? "erro não informado"}</span></li>)}</ol>}
    </section>
    <p className="page-footnote">Último aviso por e-mail: {typeof alert?.details?.sent_at === "string" ? formatDateTime(alert.details.sent_at) : "nenhum enviado"}. Os avisos vão para os e-mails dos operadores ativos.</p>
  </div>;
}
