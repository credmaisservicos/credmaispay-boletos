import Link from "next/link";
import { AlertCircle, Clock3, Search, ShieldCheck, Store, UserCheck } from "lucide-react";
import { ApplicationStatus, ErrorNote, FilterChips, Metric } from "@/components/ui";
import { saveResponseTarget } from "@/app/actions/operator-tools";
import { setQueuePause } from "@/app/actions/wave2";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadApplicationRows } from "@/lib/queries/applications";
import { formatCents, waitLabel } from "@/lib/ui/labels";
import { parseMoneyCents } from "@/lib/ui/money";
import { selectByIds } from "@/lib/queries/batch";

/** Minutes since an instant (server render). */
const minutesSince = (iso: string) => (Date.now() - Date.parse(iso)) / 60_000;
const isFuture = (iso: string) => Date.parse(iso) > Date.now();

const QUEUE_STATUSES = ["submitted", "in_review", "needs_information"];
const FILTERS = [
  { key: "todos", label: "Todos abertos", test: () => true },
  { key: "na-loja", label: "Cliente na loja", test: (row: { status: string; customer_waiting: boolean }) => row.customer_waiting && row.status === "submitted" },
  { key: "aguardando", label: "Aguardando análise", test: (row: { status: string }) => row.status === "submitted" },
  { key: "em-analise", label: "Em análise", test: (row: { status: string }) => row.status === "in_review" },
  { key: "informacao", label: "Aguardando a loja", test: (row: { status: string }) => row.status === "needs_information" },
];

export default async function OperatorQueuePage({ searchParams }: { searchParams: Promise<{ filtro?: string; q?: string; loja?: string; min?: string; max?: string; minhas?: string; "sem-permissao"?: string; meta?: string; erro?: string; pausa?: string }> }) {
  const { client, user, membership } = await requireOperator();
  const role = membership.operator_role ?? "admin";
  const params = await searchParams;
  const loaded = await loadApplicationRows(client, { statuses: QUEUE_STATUSES, ascending: true, limit: 3000 });
  const { customers, customerCpfs, stores, error } = loaded;
  // Priority only for a customer waiting in the store on an unclaimed request; then oldest submission.
  const priority = (row: { status: string; customer_waiting: boolean }) => (row.customer_waiting && row.status === "submitted" ? 0 : 1);
  const rows = [...loaded.rows].sort((a, b) => priority(a) - priority(b)
    || (a.submitted_at ?? a.created_at).localeCompare(b.submitted_at ?? b.created_at));
  const [{ data: assignments }, { data: settings }, { data: storeList }, { data: aiReviews }] = await Promise.all([
    selectByIds<{ application_id: string; user_id: string }>(client, "application_assignments", "application_id, user_id", rows.map((row) => row.id), "application_id"),
    client.from("platform_settings").select("hours_start, hours_end, hours_days, response_target_minutes, queue_paused_until, queue_pause_message").eq("singleton", true).maybeSingle(),
    client.from("stores").select("id, name").order("name").limit(500),
    selectByIds<{ application_id: string; recommendation: string }>(client, "application_ai_reviews", "application_id, recommendation", rows.map((row) => row.id), "application_id"),
  ]);
  // The AI opinion at a glance (a suggestion only; the decision stays with the analyst).
  const AI_TAG: Record<string, { label: string; className: string }> = {
    approve: { label: "IA: aprovar", className: "!bg-[var(--good-soft)] !text-[var(--good)]" },
    reject: { label: "IA: recusar", className: "!bg-[var(--bad-soft)] !text-[var(--bad)]" },
    request_info: { label: "IA: pedir informação", className: "!bg-[var(--warn-soft)] !text-[var(--warn)]" },
  };
  const aiOf = new Map(aiReviews.map((row) => [row.application_id, row.recommendation]));
  const assignedTo = new Map(assignments.map((row) => [row.application_id, row.user_id]));
  // Service hours (Brasília): outside them the queue shows a notice so stores' expectations stay right.
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const openNow = Boolean(settings) && (settings!.hours_days as number[]).includes(now.getDay()) && now.getHours() >= settings!.hours_start && now.getHours() < settings!.hours_end;
  const target = Number(settings?.response_target_minutes ?? 30);
  const pausedUntil = settings?.queue_paused_until && isFuture(settings.queue_paused_until) ? new Intl.DateTimeFormat("pt-BR", { timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(settings.queue_paused_until)) : null;
  const { data: stats } = await client.rpc("analyst_stats");
  const lateIds = new Set(rows.filter((row) => row.status === "submitted" && minutesSince(row.submitted_at ?? row.created_at) > target).map((row) => row.id));
  const toCents = (value: string | undefined) => { const cents = value ? parseMoneyCents(value) : Number.NaN; return Number.isFinite(cents) ? cents : null; };
  const minCents = toCents(params.min), maxCents = toCents(params.max);
  const storeFilter = params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : "";
  const rawQuery = (params.q ?? "").trim().slice(0, 100);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const qDigits = q.replace(/\D/g, "");
  const searched = rows
    .filter((row) => !q || [customers.get(row.customer_id), row.protocol, stores.get(row.store_id)].some((value) => value?.toLocaleLowerCase("pt-BR").includes(q))
      || (qDigits.length >= 3 && customerCpfs.get(row.customer_id)?.includes(qDigits)))
    .filter((row) => !storeFilter || row.store_id === storeFilter)
    .filter((row) => minCents === null || Number(row.proposed_sale_amount_cents) >= minCents)
    .filter((row) => maxCents === null || Number(row.proposed_sale_amount_cents) <= maxCents)
    .filter((row) => !params.minhas || assignedTo.get(row.id) === user.id);
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? FILTERS[0];
  const visible = searched.filter(filter.test);
  const waitingInStore = rows.filter(FILTERS[1].test).length;
  const hrefFor = (key: string) => {
    const search = new URLSearchParams();
    if (key !== "todos") search.set("filtro", key);
    if (rawQuery) search.set("q", rawQuery);
    if (storeFilter) search.set("loja", storeFilter);
    if (params.min) search.set("min", params.min);
    if (params.max) search.set("max", params.max);
    if (params.minhas) search.set("minhas", "1");
    const value = search.toString();
    return value ? `/operador/fila?${value}` : "/operador/fila";
  };

  return <div className="page-content">
    <div className="page-heading">
      <div><p className="eyebrow">Painel do operador</p><h1>Fila de análise</h1><p>Cliente aguardando na loja aparece primeiro; depois, os pedidos mais antigos.</p></div>
      <div className="inline-actions">{rows.some(FILTERS[2].test) && <Link className="button-primary" href="/operador/analise">Analisar em sequência ({rows.filter(FILTERS[2].test).length})</Link>}<span className="preview-badge"><ShieldCheck size={13} /> Decisão manual</span></div>
    </div>
    {settings && !openNow && <div className="info-banner" role="status">Fora do horário de atendimento ({settings.hours_start}h às {settings.hours_end}h). As lojas veem que a análise pode levar mais tempo.</div>}
    {params["sem-permissao"] && <div className="form-error mb-4" role="alert">Seu papel não permite abrir aquela página. Fale com um administrador.</div>}
    {params.meta && <div className="info-banner" role="status">Meta de resposta salva.</div>}
    {params.erro === "meta" && <div className="form-error mb-4" role="alert">Não foi possível salvar a meta (use de 5 a 1440 minutos; só administradores).</div>}
    {params.erro === "pausa" && <div className="form-error mb-4" role="alert">Não foi possível pausar a fila (só analistas e administradores).</div>}
    {pausedUntil && <div className="form-error mb-4" role="status">Fila pausada até {pausedUntil}. As lojas veem o aviso{settings?.queue_pause_message ? `: “${settings.queue_pause_message}”` : ""}.</div>}
    {stats && <p className="analyst-stats">Suas análises: <strong>{Number(stats.today)}</strong> hoje · <strong>{Number(stats.week)}</strong> em 7 dias{stats.avg_minutes_week !== null ? <> · tempo médio de resposta <strong>{Number(stats.avg_minutes_week)} min</strong></> : null}</p>}
    {lateIds.size > 0 && <div className="form-error mb-4" role="alert">{lateIds.size} solicitação(ões) passaram da meta de {target} min sem resposta{rows.some((row) => lateIds.has(row.id) && row.customer_waiting) ? ", com cliente esperando na loja" : ""}.</div>}
    <section className="metric-grid" aria-label="Resumo da fila">
      <Metric label="Cliente na loja" value={waitingInStore} note="prioridade máxima" icon={<Store size={16} />} accent={waitingInStore > 0} href={hrefFor("na-loja")} />
      <Metric label="Aguardando análise" value={rows.filter(FILTERS[2].test).length} note="ninguém assumiu ainda" icon={<Clock3 size={16} />} href={hrefFor("aguardando")} />
      <Metric label="Em análise" value={rows.filter(FILTERS[3].test).length} note="assumidas por operador" icon={<UserCheck size={16} />} href={hrefFor("em-analise")} />
      <Metric label="Aguardando a loja" value={rows.filter(FILTERS[4].test).length} note="pedido de informação enviado" icon={<AlertCircle size={16} />} href={hrefFor("informacao")} />
    </section>
    <section className="panel">
      <div className="panel-header"><div><h2>Solicitações abertas</h2><p>Atualiza sozinha quando uma loja envia ou complementa uma solicitação</p></div><span className="count-pill">{visible.length}</span></div>
      <form method="get" className="search-form" role="search">
        {filter.key !== "todos" && <input type="hidden" name="filtro" value={filter.key} />}
        <label className="screen-reader-only" htmlFor="queue-search">Buscar cliente, protocolo ou loja</label>
        <input id="queue-search" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente, protocolo ou loja" />
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
        <details className="w-full" open={Boolean(storeFilter || params.min || params.max || params.minhas)}><summary className="table-link cursor-pointer">Mais filtros</summary><div className="search-form mt-2">
        <label className="screen-reader-only" htmlFor="queue-store">Loja</label>
        <select id="queue-store" name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{(storeList ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
        <label className="screen-reader-only" htmlFor="queue-min">Valor mínimo</label><input id="queue-min" name="min" inputMode="decimal" defaultValue={params.min ?? ""} placeholder="De R$" className="!max-w-[90px]" />
        <label className="screen-reader-only" htmlFor="queue-max">Valor máximo</label><input id="queue-max" name="max" inputMode="decimal" defaultValue={params.max ?? ""} placeholder="Até R$" className="!max-w-[90px]" />
        <label className="inline-flex items-center gap-1 text-[11px]"><input type="checkbox" name="minhas" value="1" defaultChecked={Boolean(params.minhas)} /> Só as minhas</label>
        <button className="button-secondary" type="submit">Aplicar</button></div></details>
      </form>
      <FilterChips active={filter.key} items={FILTERS.map((item) => ({ key: item.key, label: item.label, href: hrefFor(item.key), count: searched.filter(item.test).length }))} />
      {error && <ErrorNote>Não foi possível carregar a fila. Atualize a página.</ErrorNote>}
      {!error && visible.length === 0 && <p className="empty-state">{rows.length === 0 ? "Nenhuma solicitação aberta no momento." : "Nenhum pedido neste filtro."}</p>}
      {visible.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[860px]">
        <thead><tr><th>Cliente / protocolo</th><th>Loja</th><th>Proposta</th><th>Status</th><th>Espera</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{visible.map((row) => {
          const inStore = row.customer_waiting && row.status === "submitted";
          const since = row.submitted_at ?? row.created_at;
          return <tr key={row.id} className={inStore ? "is-priority" : ""}>
            <td><Link href={`/operador/solicitacoes/${row.id}`} className="row-title">{customers.get(row.customer_id) ?? "Cliente"}</Link><small>{row.protocol}{inStore && <span className="priority-tag">Cliente na loja</span>}{assignedTo.has(row.id) && <span className="priority-tag !bg-[#eef4fc] !text-[#1757b9]">{assignedTo.get(row.id) === user.id ? "Com você" : "Atribuída"}</span>}{AI_TAG[aiOf.get(row.id) ?? ""] && <span className={`priority-tag ${AI_TAG[aiOf.get(row.id)!].className}`}>{AI_TAG[aiOf.get(row.id)!].label}</span>}</small>
              <small className="md:!hidden">{stores.get(row.store_id) ?? "Loja"} · <strong>{formatCents(row.proposed_sale_amount_cents)}</strong> · {waitLabel(since)}</small>
              <Link href={`/operador/solicitacoes/${row.id}`} className="button-primary !min-h-8 !px-3 !mt-1.5 md:!hidden">{row.status === "submitted" ? "Analisar" : "Abrir"}</Link></td>
            <td className="text-muted">{stores.get(row.store_id) ?? "Loja"}</td>
            <td><strong className="block">{formatCents(row.proposed_sale_amount_cents)}</strong><small>{row.sale_description || "Venda parcelada"} · {row.proposed_installment_count} × {formatCents(row.proposed_installment_cents)} · {frequencyLabel(row.proposed_payment_frequency)}</small></td>
            <td><ApplicationStatus status={row.status} /></td>
            <td><span className={`wait-time ${inStore || lateIds.has(row.id) ? "urgent" : ""}`}><Clock3 size={12} /> {waitLabel(since)}{lateIds.has(row.id) ? " · fora da meta" : ""}</span></td>
            <td className="text-right"><Link href={`/operador/solicitacoes/${row.id}`} className={row.status === "submitted" ? "button-primary !min-h-8 !px-3" : "table-link"}>{row.status === "submitted" ? "Analisar" : "Abrir"}</Link></td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
    {operatorCan(role, "credit") && <form action={setQueuePause} className="detail-card target-form mt-3">
      <label htmlFor="pause-minutes">Pausar a fila (avisa as lojas)</label>
      <select id="pause-minutes" name="minutes" defaultValue="0"><option value="0">{pausedUntil ? "Retomar agora" : "Sem pausa"}</option><option value="15">15 min</option><option value="30">30 min</option><option value="60">1 hora</option><option value="120">2 horas</option></select>
      <input name="message" maxLength={200} placeholder="Motivo (ex.: almoço)" />
      <button className="button-secondary" type="submit">Aplicar</button>
    </form>}
    {operatorCan(role, "admin") && <form action={saveResponseTarget} className="detail-card target-form mt-3">
      <label htmlFor="response-target">Meta de tempo de resposta (minutos)</label>
      <input id="response-target" name="minutes" type="number" min={5} max={1440} defaultValue={target} />
      <button className="button-secondary" type="submit">Salvar meta</button>
      <small className="text-muted">Pedidos sem resposta depois desse tempo ficam destacados na fila.</small>
    </form>}
  </div>;
}
