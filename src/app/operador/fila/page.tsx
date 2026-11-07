import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { AlertCircle, ChevronDown, Clock3, Search, ShieldCheck, Store, Trash2, UserCheck } from "lucide-react";
import { ErrorNote, FilterChips, Metric } from "@/components/ui";
import { saveResponseTarget } from "@/app/actions/operator-tools";
import { deleteQueueFilter, saveQueueFilter } from "@/app/actions/operator-saved-filters";
import { setQueuePause } from "@/app/actions/wave2";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadApplicationRows } from "@/lib/queries/applications";
import { formatCents, waitLabel } from "@/lib/ui/labels";
import { parseMoneyCents } from "@/lib/ui/money";
import { normalizeSavedQueueFilter } from "@/lib/operator/saved-queue-filter";
import { selectByIds } from "@/lib/queries/batch";
import { QueueResults, QUEUE_PAGE_SIZE } from "@/components/operator/queue-results";

/** Minutes since an instant (server render). */
const minutesSince = (iso: string) => (Date.now() - Date.parse(iso)) / 60_000;
const isFuture = (iso: string) => Date.parse(iso) > Date.now();

const QUEUE_STATUSES = ["submitted", "in_review", "needs_information"];
/** Sort choices. The default keeps the queue order: customer waiting in the store first, then the oldest. */
const ORDER: Record<string, string> = { espera: "Mais antigas primeiro", maior: "Maior valor", menor: "Menor valor", recentes: "Mais recentes" };
const FILTERS = [
  { key: "todos", label: "Todos abertos", test: () => true },
  { key: "na-loja", label: "Cliente na loja", test: (row: { status: string; customer_waiting: boolean }) => row.customer_waiting && row.status === "submitted" },
  { key: "aguardando", label: "Aguardando análise", test: (row: { status: string }) => row.status === "submitted" },
  { key: "em-analise", label: "Em análise", test: (row: { status: string }) => row.status === "in_review" },
  { key: "informacao", label: "Aguardando a loja", test: (row: { status: string }) => row.status === "needs_information" },
];

export default async function OperatorQueuePage({ searchParams }: { searchParams: Promise<{ filtro?: string; q?: string; loja?: string; min?: string; max?: string; minhas?: string; ordem?: string; pagina?: string; "sem-permissao"?: string; meta?: string; erro?: string; pausa?: string; salvo?: string; removido?: string }> }) {
  const { client, user, membership } = await requireOperator();
  const role = membership.operator_role ?? "admin";
  const params = await searchParams;
  // shortcut: loads every OPEN request (cap 3000) and filters/counts in memory; move search, counts and paging to an RPC when the open queue passes ~500.
  const loaded = await loadApplicationRows(client, { statuses: QUEUE_STATUSES, ascending: true, limit: 3000 });
  const { customers, customerCpfs, stores, error } = loaded;
  // Priority only for a customer waiting in the store on an unclaimed request; then oldest submission.
  const priority = (row: { status: string; customer_waiting: boolean }) => (row.customer_waiting && row.status === "submitted" ? 0 : 1);
  const rows = [...loaded.rows].sort((a, b) => priority(a) - priority(b)
    || (a.submitted_at ?? a.created_at).localeCompare(b.submitted_at ?? b.created_at));
  const [{ data: assignments }, { data: settings }, { data: storeList }, { data: aiReviews }, { data: savedFilters, error: savedFiltersError }] = await Promise.all([
    selectByIds<{ application_id: string; user_id: string }>(client, "application_assignments", "application_id, user_id", rows.map((row) => row.id), "application_id"),
    client.from("platform_settings").select("hours_start, hours_end, hours_days, response_target_minutes, queue_paused_until, queue_pause_message").eq("singleton", true).maybeSingle(),
    client.from("stores").select("id, name").order("name").limit(500),
    selectByIds<{ application_id: string; recommendation: string }>(client, "application_ai_reviews", "application_id, recommendation", rows.map((row) => row.id), "application_id"),
    client.from("operator_saved_filters").select("id, name, query").eq("user_id", user.id).order("created_at", { ascending: false }).limit(10),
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
  const storeFilter = params.loja && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(params.loja) ? params.loja : "";
  const rawQuery = queryText(params.q);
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
  const order = params.ordem && ORDER[params.ordem] ? params.ordem : "espera";
  const sorted = order === "espera" ? visible : [...visible].sort((a, b) => order === "maior" ? Number(b.proposed_sale_amount_cents) - Number(a.proposed_sale_amount_cents)
    : order === "menor" ? Number(a.proposed_sale_amount_cents) - Number(b.proposed_sale_amount_cents)
    : (b.submitted_at ?? b.created_at).localeCompare(a.submitted_at ?? a.created_at));
  const waitingInStore = rows.filter(FILTERS[1].test).length;
  const hrefFor = (key: string, page = 1) => {
    const search = new URLSearchParams();
    if (key !== "todos") search.set("filtro", key);
    if (rawQuery) search.set("q", rawQuery);
    if (storeFilter) search.set("loja", storeFilter);
    if (params.min && minCents !== null) search.set("min", params.min);
    if (params.max && maxCents !== null) search.set("max", params.max);
    if (params.minhas) search.set("minhas", "1");
    if (order !== "espera") search.set("ordem", order);
    if (page > 1) search.set("pagina", String(page));
    const value = search.toString();
    return value ? `/operador/fila?${value}` : "/operador/fila";
  };
  const currentHref = hrefFor(filter.key);
  const currentQuery = normalizeSavedQueueFilter(currentHref.includes("?") ? currentHref.slice(currentHref.indexOf("?") + 1) : "");
  const pageCount = Math.max(1, Math.ceil(visible.length / QUEUE_PAGE_SIZE));
  const requestedPage = Number(params.pagina ?? "1");
  const page = Number.isInteger(requestedPage) ? Math.max(1, Math.min(requestedPage, pageCount)) : 1;
  const pageStart = (page - 1) * QUEUE_PAGE_SIZE;
  const pageRows = sorted.slice(pageStart, pageStart + QUEUE_PAGE_SIZE);
  const queueReturn = hrefFor(filter.key, page);

  return <div className="page-content">
    <div className="page-heading">
      <div><p className="eyebrow">Painel do operador</p><h1>Fila de análise</h1><p>Cliente aguardando na loja aparece primeiro; depois, os pedidos mais antigos.</p></div>
      <div className="inline-actions">{rows.some(FILTERS[2].test) && <Link className="button-primary" href={`/operador/analise?queue_return=${encodeURIComponent(queueReturn)}`}>Analisar em sequência ({rows.filter(FILTERS[2].test).length})</Link>}<span className="preview-badge"><ShieldCheck size={13} /> Decisão manual</span></div>
    </div>
    {settings && !openNow && <div className="info-banner" role="status">Fora do horário de atendimento ({settings.hours_start}h às {settings.hours_end}h). As lojas veem que a análise pode levar mais tempo.</div>}
    {params["sem-permissao"] && <div className="form-error mb-4" role="alert">Seu papel não permite abrir aquela página. Fale com um administrador.</div>}
    {params.meta && <div className="info-banner" role="status">Meta de resposta salva.</div>}
    {params.salvo === "1" && <div className="info-banner" role="status">Filtro salvo.</div>}
    {params.removido === "1" && <div className="info-banner" role="status">Filtro removido.</div>}
    {params.erro === "filtro" && <div className="form-error mb-4" role="alert">Não foi possível salvar ou remover. Confira o nome, o limite de 10 filtros e a conexão.</div>}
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
        <details className="w-full" open={Boolean(storeFilter || params.min || params.max || params.minhas || order !== "espera")}><summary className="table-link cursor-pointer disclosure-button">Mais filtros</summary><div className="search-form mt-2">
        <label className="screen-reader-only" htmlFor="queue-store">Loja</label>
        <select id="queue-store" name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{(storeList ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
        <label className="screen-reader-only" htmlFor="queue-min">Valor mínimo</label><input id="queue-min" name="min" inputMode="decimal" defaultValue={params.min ?? ""} placeholder="De R$" className="!max-w-[90px]" />
        <label className="screen-reader-only" htmlFor="queue-max">Valor máximo</label><input id="queue-max" name="max" inputMode="decimal" defaultValue={params.max ?? ""} placeholder="Até R$" className="!max-w-[90px]" />
        <label className="screen-reader-only" htmlFor="queue-order">Ordenar por</label>
        <select id="queue-order" name="ordem" defaultValue={order}>{Object.entries(ORDER).map(([key, label]) => <option key={key} value={key}>Ordenar: {label}</option>)}</select>
        <label className="inline-flex items-center gap-1 text-[12px]"><input type="checkbox" name="minhas" value="1" defaultChecked={Boolean(params.minhas)} /> Só as minhas</label>
        <button className="button-secondary" type="submit">Aplicar</button></div></details>
      </form>
      <FilterChips active={filter.key} items={FILTERS.map((item) => ({ key: item.key, label: item.label, href: hrefFor(item.key), count: searched.filter(item.test).length }))} />
      <details className="queue-admin detail-card mt-3" open={Boolean(params.salvo || params.removido || params.erro === "filtro" || savedFiltersError)}>
        <summary className="button-secondary saved-filters-trigger"><span>Filtros salvos</span><span className="count-pill">{savedFilters?.length ?? 0}/10</span><ChevronDown className="saved-filters-chevron" size={18} aria-hidden="true" /></summary>
        {savedFiltersError ? <p className="form-error mt-3" role="alert">Não foi possível carregar os filtros salvos.</p> : <>
          {savedFilters?.length ? <ul className="action-list mt-3">{savedFilters.map((saved) => {
            const query = normalizeSavedQueueFilter(saved.query);
            return <li key={saved.id} className="action-item">
              {query === null
                ? <span className="text-muted">{saved.name} (filtro inválido)</span>
                : <Link className="table-link min-w-0" href={query ? "/operador/fila?" + query : "/operador/fila"}>{saved.name}</Link>}
              <form action={deleteQueueFilter}>
                <input type="hidden" name="id" value={saved.id} />
                <input type="hidden" name="query" value={currentQuery ?? ""} />
                <button className="button-secondary" type="submit" aria-label={"Remover filtro " + saved.name}><Trash2 size={14} /><span className="screen-reader-only">Remover</span></button>
              </form>
            </li>;
          })}</ul> : <p className="empty-state mt-3">Nenhum filtro salvo.</p>}
          {savedFilters && savedFilters.length >= 10
            ? <p className="text-muted mt-3">Limite de 10 filtros por operador.</p>
            : currentQuery === null
              ? <p className="text-muted mt-3">Este conjunto de filtros excede o limite salvo de 300 caracteres.</p>
              : <form action={saveQueueFilter} className="target-form mt-3">
                <label className="screen-reader-only" htmlFor="saved-queue-filter-name">Nome do filtro</label>
                <input id="saved-queue-filter-name" name="name" required maxLength={40} aria-label="Nome do filtro" placeholder="Ex.: minhas acima de R$ 2 mil" />
                <input type="hidden" name="query" value={currentQuery} />
                <button className="button-secondary" type="submit">Salvar filtros atuais</button>
              </form>}
        </>}
      </details>
      {error && <ErrorNote retry>Não foi possível carregar a fila. Atualize a página.</ErrorNote>}
      {!error && visible.length === 0 && <p className="empty-state">{rows.length === 0 ? "Nenhuma solicitação aberta no momento." : "Nenhum pedido neste filtro."}</p>}
      {visible.length > 0 && <QueueResults
        returnTo={queueReturn}
        totalCount={visible.length}
        page={page}
        pageCount={pageCount}
        previousHref={page > 1 ? hrefFor(filter.key, page - 1) : null}
        nextHref={page < pageCount ? hrefFor(filter.key, page + 1) : null}
        items={pageRows.map((row) => ({
        id: row.id,
        protocol: row.protocol,
        customerName: customers.get(row.customer_id) ?? "Cliente",
        storeName: stores.get(row.store_id) ?? "Loja",
        amount: formatCents(row.proposed_sale_amount_cents),
        description: row.sale_description || "Venda parcelada",
        installments: `${row.proposed_installment_count} × ${formatCents(row.proposed_installment_cents)} · ${frequencyLabel(row.proposed_payment_frequency)}`,
        status: row.status,
        waiting: waitLabel(row.submitted_at ?? row.created_at),
        inStore: row.customer_waiting && row.status === "submitted",
        late: lateIds.has(row.id),
        assigned: assignedTo.get(row.id) === user.id ? "mine" : assignedTo.has(row.id) ? "other" : null,
        aiLabel: AI_TAG[aiOf.get(row.id) ?? ""]?.label ?? null,
        aiClassName: AI_TAG[aiOf.get(row.id) ?? ""]?.className ?? null,
      }))}
      />}
    </section>
    {(operatorCan(role, "credit") || operatorCan(role, "admin")) && <details className="queue-admin detail-card mt-3" open={Boolean(pausedUntil || params.meta || params.erro === "meta" || params.erro === "pausa")}>
      <summary className="table-link cursor-pointer disclosure-button">Configurar a fila (pausa e meta de resposta)</summary>
    {operatorCan(role, "credit") && <form action={setQueuePause} className="target-form mt-3">
      <label htmlFor="pause-minutes">Pausar a fila (avisa as lojas)</label>
      <select id="pause-minutes" name="minutes" defaultValue="0"><option value="0">{pausedUntil ? "Retomar agora" : "Sem pausa"}</option><option value="15">15 min</option><option value="30">30 min</option><option value="60">1 hora</option><option value="120">2 horas</option></select>
      <input name="message" maxLength={200} placeholder="Motivo (ex.: almoço)" />
      <button className="button-secondary" type="submit">Aplicar</button>
    </form>}
    {operatorCan(role, "admin") && <form action={saveResponseTarget} className="target-form mt-3">
      <label htmlFor="response-target">Meta de tempo de resposta (minutos)</label>
      <input id="response-target" name="minutes" type="number" min={5} max={1440} defaultValue={target} />
      <button className="button-secondary" type="submit">Salvar meta</button>
      <small className="text-muted">Pedidos sem resposta depois desse tempo ficam destacados na fila.</small>
    </form>}
    </details>}
  </div>;
}
