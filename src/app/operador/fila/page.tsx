import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ChevronDown, Search, ShieldCheck, Trash2 } from "lucide-react";
import { RingChart } from "@/components/charts";
import { ErrorNote, FilterChips } from "@/components/ui";
import { saveResponseTarget } from "@/app/actions/operator-tools";
import { deleteQueueFilter, saveQueueFilter } from "@/app/actions/operator-saved-filters";
import { setQueuePause } from "@/app/actions/wave2";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import type { ApplicationListRow } from "@/lib/queries/applications";
import { formatCents, waitLabel } from "@/lib/ui/labels";
import { parseMoneyCents } from "@/lib/ui/money";
import { normalizeSavedQueueFilter } from "@/lib/operator/saved-queue-filter";
import { QueueResults } from "@/components/operator/queue-results";

const clock = () => Date.now();
const isFuture = (iso: string) => Date.parse(iso) > clock();

type QueuePage = {items:(ApplicationListRow & {customer_name:string;store_name:string;assigned_to:string|null;recommendation:string|null;late:boolean})[];count:number;page:number;page_count:number;total_open:number;late_count:number;late_waiting_count:number;waiting_count:number;counts:Record<string,number>;open_counts:Record<string,number>};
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
  const toCents = (value: string | undefined) => { const cents=value?parseMoneyCents(value):Number.NaN;return Number.isFinite(cents)?cents:null; };
  const minCents=toCents(params.min),maxCents=toCents(params.max);
  const storeFilter=params.loja&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(params.loja)?params.loja:"";
  const rawQuery=queryText(params.q).slice(0,100);
  const filter=FILTERS.find(item=>item.key===params.filtro)??FILTERS[0];
  const order=params.ordem&&ORDER[params.ordem]?params.ordem:"espera";
  const requestedPage=Number(params.pagina??"1");
  const [queueResult,{data:settings},{data:storeList},{data:savedFilters,error:savedFiltersError},{data:stats}]=await Promise.all([
    client.rpc("operator_analysis_queue",{p_page:Number.isInteger(requestedPage)?Math.max(1,Math.min(1000000,requestedPage)):1,p_filter:filter.key,p_query:rawQuery,p_store:storeFilter||null,p_min:minCents,p_max:maxCents,p_mine:Boolean(params.minhas),p_order:order}),
    client.from("platform_settings").select("hours_start,hours_end,hours_days,response_target_minutes,queue_paused_until,queue_pause_message").eq("singleton",true).maybeSingle(),
    client.from("stores").select("id,name").order("name").limit(500),
    client.from("operator_saved_filters").select("id,name,query").eq("user_id",user.id).order("created_at",{ascending:false}).limit(10),
    client.rpc("analyst_stats"),
  ]);
  const result=queueResult.data as QueuePage|null,error=queueResult.error;
  const pageRows=result?.items??[],page=result?.page??1;
  const counts=result?.counts??{},openCounts=result?.open_counts??{};
  const waitingInStore=result?.waiting_count??0;
  // The AI opinion at a glance (a suggestion only; the decision stays with the analyst).
  const AI_TAG: Record<string, { label: string; className: string }> = {
    approve: { label: "IA: aprovar", className: "!bg-[var(--good-soft)] !text-[var(--good)]" },
    reject: { label: "IA: recusar", className: "!bg-[var(--bad-soft)] !text-[var(--bad)]" },
    request_info: { label: "IA: pedir informação", className: "!bg-[var(--warn-soft)] !text-[var(--warn)]" },
  };
  // Service hours (Brasília): outside them the queue shows a notice so stores' expectations stay right.
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const openNow = Boolean(settings) && (settings!.hours_days as number[]).includes(now.getDay()) && now.getHours() >= settings!.hours_start && now.getHours() < settings!.hours_end;
  const target = Number(settings?.response_target_minutes ?? 30);
  const pausedUntil = settings?.queue_paused_until && isFuture(settings.queue_paused_until) ? new Intl.DateTimeFormat("pt-BR", { timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(settings.queue_paused_until)) : null;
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
  const queueReturn = hrefFor(filter.key, page);

  const totalOpen = result?.total_open ?? 0, lateCount = result?.late_count ?? 0;
  const flow = [
    { key: "na-loja", label: "Cliente na loja", value: waitingInStore, note: "atenda primeiro", hot: waitingInStore > 0 },
    { key: "aguardando", label: "Aguardando análise", value: openCounts.aguardando ?? 0, note: "ninguém assumiu" },
    { key: "em-analise", label: "Em análise", value: openCounts["em-analise"] ?? 0, note: "com um analista" },
    { key: "informacao", label: "Aguardando a loja", value: openCounts.informacao ?? 0, note: "documento pedido" },
  ];
  return <div className="page-content queue-page">
    <div className="page-heading">
      <div><p className="eyebrow">Análise de crédito</p><h1>Fila de análise</h1><p>Cliente esperando na loja aparece primeiro; depois, as fichas mais antigas. A decisão é sempre de uma pessoa.</p></div>
      <div className="inline-actions">{(openCounts.aguardando??0)>0 && <Link className="button-primary" href={`/operador/analise?queue_return=${encodeURIComponent(queueReturn)}`}>Analisar em sequência ({openCounts.aguardando??0})</Link>}<span className="preview-badge"><ShieldCheck size={13} /> Decisão manual</span></div>
    </div>
    {params["sem-permissao"] && <div className="form-error mb-4" role="alert">Seu papel não permite abrir aquela página. Fale com um administrador.</div>}
    {params.meta && <div className="info-banner" role="status">Meta de resposta salva.</div>}
    {params.salvo === "1" && <div className="info-banner" role="status">Filtro salvo.</div>}
    {params.removido === "1" && <div className="info-banner" role="status">Filtro removido.</div>}
    {params.erro === "filtro" && <div className="form-error mb-4" role="alert">Não foi possível salvar ou remover. Confira o nome, o limite de 10 filtros e a conexão.</div>}
    {params.erro === "meta" && <div className="form-error mb-4" role="alert">Não foi possível salvar a meta (use de 5 a 1440 minutos; só administradores).</div>}
    {params.erro === "pausa" && <div className="form-error mb-4" role="alert">Não foi possível pausar a fila (só analistas e administradores).</div>}
    {lateCount > 0 && <div className="form-error mb-4" role="alert">{lateCount} ficha(s) passaram da meta de {target} min sem resposta{(result?.late_waiting_count??0)>0 ? ", com cliente esperando na loja" : ""}.</div>}
    <nav className="queue-flow" aria-label="Etapas da fila">{flow.map((step, index) => <Link key={step.key} href={hrefFor(step.key)} aria-current={filter.key === step.key ? "page" : undefined} className={step.hot ? "is-hot" : undefined}>
      <small>{index + 1}. {step.label}</small><strong>{step.value}</strong><span>{step.note}</span></Link>)}</nav>
    <div className="work-layout">
      <section className="panel">
        <div className="panel-header"><div><h2>Fichas abertas</h2><p>Atualiza sozinha quando uma loja envia ou complementa uma ficha</p></div><span className="count-pill">{(result?.count??0)}</span></div>
        <form method="get" className="search-form" role="search">
          {filter.key !== "todos" && <input type="hidden" name="filtro" value={filter.key} />}
          <label className="screen-reader-only" htmlFor="queue-search">Buscar cliente, protocolo ou loja</label>
          <input id="queue-search" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente, protocolo ou loja" />
          <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
          <details className="w-full" open={Boolean(storeFilter || params.min || params.max || params.minhas || order !== "espera")}><summary className="table-link cursor-pointer disclosure-button">Mais filtros</summary><div className="filter-drawer">
          <label className="filter-drawer-field" htmlFor="queue-store">Loja<select id="queue-store" name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{(storeList ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
          <label className="filter-drawer-field is-amount" htmlFor="queue-min">Valor mínimo<input id="queue-min" name="min" inputMode="decimal" defaultValue={params.min ?? ""} placeholder="R$ 0,00" /></label>
          <label className="filter-drawer-field is-amount" htmlFor="queue-max">Valor máximo<input id="queue-max" name="max" inputMode="decimal" defaultValue={params.max ?? ""} placeholder="R$ 0,00" /></label>
          <label className="filter-drawer-field" htmlFor="queue-order">Ordenar por<select id="queue-order" name="ordem" defaultValue={order}>{Object.entries(ORDER).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className="filter-drawer-check"><input type="checkbox" name="minhas" value="1" defaultChecked={Boolean(params.minhas)} /> Só as minhas</label>
          <button className="button-primary" type="submit">Aplicar filtros</button></div></details>
        </form>
        <FilterChips active={filter.key} items={FILTERS.map((item) => ({ key: item.key, label: item.label, href: hrefFor(item.key), count: counts[item.key]??0 }))} />
        {error && <ErrorNote retry>Não foi possível carregar a fila. Atualize a página.</ErrorNote>}
        {!error && (result?.count??0) === 0 && <div className="queue-empty"><ShieldCheck size={30} aria-hidden="true" /><strong>{totalOpen === 0 ? "Fila zerada" : "Nenhuma ficha neste filtro"}</strong><span>{totalOpen === 0 ? "Quando uma loja enviar uma ficha, ela aparece aqui e a loja é avisada da decisão." : "Volte para todas as abertas ou ajuste a busca."}</span>{totalOpen > 0 && <Link className="button-secondary" href={hrefFor("todos")}>Todas as abertas</Link>}</div>}
        {(result?.count??0) > 0 && <QueueResults
          returnTo={queueReturn}
          totalCount={(result?.count??0)}
          page={page}
          pageHref={(n) => hrefFor(filter.key, n)}
          items={pageRows.map((row) => ({
          id: row.id,
          protocol: row.protocol,
          customerName: row.customer_name,
          storeName: row.store_name,
          amount: formatCents(row.proposed_sale_amount_cents),
          description: row.sale_description || "Venda parcelada",
          installments: `${row.proposed_installment_count} × ${formatCents(row.proposed_installment_cents)} · ${frequencyLabel(row.proposed_payment_frequency)}`,
          status: row.status,
          waiting: waitLabel(row.submitted_at ?? row.created_at),
          inStore: row.customer_waiting && row.status === "submitted",
          late: row.late,
          sla: row.status === "submitted" ? (clock() - Date.parse(row.submitted_at ?? row.created_at)) / 60_000 / target : undefined,
          assigned: row.assigned_to === user.id ? "mine" : row.assigned_to ? "other" : null,
          aiLabel: AI_TAG[row.recommendation ?? ""]?.label ?? null,
          aiClassName: AI_TAG[row.recommendation ?? ""]?.className ?? null,
        }))}
        />}
      </section>
      <aside className="work-rail" aria-label="Prazo, produção e configuração">
        <section className="panel"><RingChart title="Dentro da meta" caption={`Meta: responder em ${target} min`} share={totalOpen ? (totalOpen - lateCount) / totalOpen : 1} center={totalOpen ? `${Math.round((totalOpen - lateCount) / totalOpen * 100)}%` : "100%"} centerLabel="no prazo" rows={[
          { label: "No prazo", display: String(totalOpen - lateCount), tone: "solid" },
          { label: "Fora da meta", display: String(lateCount), tone: lateCount ? "bad" : "hollow" },
        ]} /></section>
        <section className="panel"><h2>Sua produção</h2><dl className="inbox-facts">
          <div><dt>Decididas hoje</dt><dd>{stats ? Number(stats.today) : 0}</dd></div>
          <div><dt>Em 7 dias</dt><dd>{stats ? Number(stats.week) : 0}</dd></div>
          <div><dt>Tempo médio</dt><dd>{stats?.avg_minutes_week != null ? `${Number(stats.avg_minutes_week)} min` : "—"}</dd></div>
          <div><dt>Abertas agora</dt><dd>{totalOpen}</dd></div>
        </dl></section>
        <section className="panel"><h2>Atendimento</h2>
          <ul className="channel-list">
            <li className={pausedUntil || !openNow ? "is-off" : undefined}><span>{pausedUntil ? "Fila pausada" : openNow ? "Fila aberta" : "Fora do horário"}</span><small>{pausedUntil ? `até ${pausedUntil}` : settings ? `${settings.hours_start}h às ${settings.hours_end}h` : "—"}</small></li>
          </ul>
          {pausedUntil && settings?.queue_pause_message && <p className="form-microcopy">As lojas veem: “{settings.queue_pause_message}”.</p>}
          {!openNow && !pausedUntil && <p className="form-microcopy">As lojas veem que a análise pode levar mais tempo.</p>}
          {operatorCan(role, "credit") && <form action={setQueuePause} className="target-form mt-3">
            <label htmlFor="pause-minutes">Pausar a fila (avisa as lojas)</label>
            <select id="pause-minutes" name="minutes" defaultValue="0"><option value="0">{pausedUntil ? "Retomar agora" : "Sem pausa"}</option><option value="15">15 min</option><option value="30">30 min</option><option value="60">1 hora</option><option value="120">2 horas</option></select>
            <input name="message" maxLength={200} placeholder="Motivo (ex.: almoço)" />
            <button className="button-secondary" type="submit">Aplicar</button>
          </form>}
          {operatorCan(role, "admin") && <form action={saveResponseTarget} className="target-form mt-3">
            <label htmlFor="response-target">Meta de resposta (minutos)</label>
            <input id="response-target" name="minutes" type="number" min={5} max={1440} defaultValue={target} />
            <button className="button-secondary" type="submit">Salvar meta</button>
          </form>}
        </section>
        <details className="queue-admin panel" open={Boolean(params.salvo || params.removido || params.erro === "filtro" || savedFiltersError)}>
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
      </aside>
    </div>
  </div>;
}
