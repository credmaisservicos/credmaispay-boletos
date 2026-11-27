import { cpfHref, searchTerm } from "@/lib/security/document-ref.mjs";
import { customerComparisonHref } from "@/lib/operator/customer-similarity";
import { ActionMenu } from "@/components/action-menu";
import { SearchForm } from "@/components/search-form";
import Link from "next/link";
import type { CSSProperties } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ChevronDown, Eye, Play, ShieldCheck, Trash2 } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { ModalAction } from "@/components/modal-action";
import { CountUp } from "@/components/operator/count-up";
import { QueueLive } from "@/components/operator/queue-live";
import { saveResponseTarget } from "@/app/actions/operator-tools";
import { deleteQueueFilter, saveQueueFilter } from "@/app/actions/operator-saved-filters";
import { assignFromQueue, claimNextApplication, setApplicationPriority, setAutoAssign } from "@/app/actions/credit-queue";
import { setQueuePause } from "@/app/actions/wave2";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import type { ApplicationListRow } from "@/lib/queries/applications";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { APPLICATION_STATUS_LABELS, formatCents, formatDateTime, todayInBrazil, waitLabel } from "@/lib/ui/labels";
import { parseMoneyCents } from "@/lib/ui/money";
import { normalizeSavedQueueFilter } from "@/lib/operator/saved-queue-filter";
import "./queue-board.css";

const clock = () => Date.now();
const isFuture = (iso: string) => Date.parse(iso) > clock();
const QUEUE_PAGE_SIZE = 40;
/** Someone who pinged the request in the last 3 minutes is "looking at it". */
const VIEWER_WINDOW_MS = 3 * 60_000;

type QueuePage = {items:(ApplicationListRow & {customer_name:string;store_name:string;assigned_to:string|null;recommendation:string|null;late:boolean})[];count:number;page:number;page_count:number;total_open:number;late_count:number;late_waiting_count:number;waiting_count:number;counts:Record<string,number>;open_counts:Record<string,number>};
/** Sort choices. The default keeps the queue order: customer waiting in the store first, then the oldest. */
const ORDER: Record<string, string> = { espera: "Mais antigas primeiro", maior: "Maior valor", menor: "Menor valor", recentes: "Mais recentes" };
const FILTERS = [
  { key: "todos", label: "Todos abertos" },
  { key: "na-loja", label: "Cliente na loja" },
  { key: "aguardando", label: "Aguardando análise" },
  { key: "em-analise", label: "Em análise" },
  { key: "informacao", label: "Aguardando a loja" },
];
// The AI opinion at a glance (a suggestion only; the decision stays with the analyst).
const AI_TAG: Record<string, string> = { approve: "IA sugere aprovar", reject: "IA sugere recusar", request_info: "IA sugere pedir informação" };
const digits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");

export default async function OperatorQueuePage({ searchParams }: { searchParams: Promise<{ filtro?: string; q?: string; loja?: string; min?: string; max?: string; minhas?: string; ordem?: string; pagina?: string; "sem-permissao"?: string; meta?: string; erro?: string; pausa?: string; salvo?: string; removido?: string; atribuida?: string; vazia?: string; ref?: string }> }) {
  const { client, user, membership } = await requireOperator();
  const raw = client as unknown as SupabaseClient;
  const role = membership.operator_role;
  const canCredit = operatorCan(role, "credit");
  const isAdmin = operatorCan(role, "admin");
  const params = await searchParams;
  const toCents = (value: string | undefined) => { const cents=value?parseMoneyCents(value):Number.NaN;return Number.isFinite(cents)?cents:null; };
  const minCents=toCents(params.min),maxCents=toCents(params.max);
  const storeFilter=params.loja&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(params.loja)?params.loja:"";
  const {term:rawQuery,ref}=searchTerm(params);
  const filter=FILTERS.find(item=>item.key===params.filtro)??FILTERS[0];
  const order=params.ordem&&Object.hasOwn(ORDER,params.ordem)?params.ordem:"espera";
  const requestedPage=Number(params.pagina??"1");
  const dayStart = `${todayInBrazil()}T00:00:00-03:00`;
  const [queueResult,{data:settings},{data:storeList,error:storesError},{data:savedFilters,error:savedFiltersError},{data:stats},{data:autoRow},{data:team},{data:decidedToday,error:decisionsError},{data:waitingApps}]=await Promise.all([
    client.rpc("operator_analysis_queue",{p_page:Number.isInteger(requestedPage)?Math.max(1,Math.min(1000000,requestedPage)):1,p_filter:filter.key,p_query:rawQuery,p_store:storeFilter||null,p_min:minCents,p_max:maxCents,p_mine:Boolean(params.minhas),p_order:order}),
    client.from("platform_settings").select("hours_start,hours_end,hours_days,response_target_minutes,queue_paused_until,queue_pause_message").eq("singleton",true).maybeSingle(),
    loadOperatorStoreOptions(client),
    client.from("operator_saved_filters").select("id,name,query").eq("user_id",user.id).eq("page","fila").order("created_at",{ascending:false}).limit(10),
    client.rpc("analyst_stats"),
    raw.from("platform_settings").select("auto_assign_enabled").eq("singleton",true).maybeSingle(),
    client.from("user_memberships").select("user_id,display_name,operator_role").eq("role","operator").eq("active",true).limit(100),
    selectAllPages<{ application_id: string; operator_id: string; action: string; created_at: string }>((from, to) =>
      client.from("application_decisions").select("application_id,operator_id,action,created_at").gte("created_at", dayStart)
        .order("created_at").order("id").range(from, to), Infinity),
    client.from("applications").select("id,protocol,customer_id,store_id").eq("status","needs_information").order("submitted_at",{ascending:true}).limit(8),
  ]);
  const result=queueResult.error?null:queueResult.data as QueuePage|null;
  const pageRows=result?.items??[],page=result?.page??1;
  const counts=result?.counts??{},openCounts=result?.open_counts??{};
  const autoAssign=Boolean((autoRow as {auto_assign_enabled?:boolean}|null)?.auto_assign_enabled);
  const operatorName=new Map((team??[]).map(member=>[member.user_id,member.display_name??`Operador ${member.user_id.slice(0,4)}`]));
  const creditTeam=(team??[]).filter(member=>operatorCan(member.operator_role,"credit"));

  // Second round: details of the rows on screen and of the "waiting for the store" lane.
  const lane=(waitingApps??[]) as {id:string;protocol:string;customer_id:string;store_id:string}[];
  const pageIds=pageRows.map(row=>row.id);
  const [{data:customerRows},{data:applicationContexts},{data:viewerRows},{data:requestRows},{data:firstSeen,error:submissionsError},{data:visibleStores},{data:creditPortfolios},similarity]=await Promise.all([
    selectByIds<{id:string;full_name:string;cpf:string}>(client,"customers","id, full_name, cpf",[...pageRows.map(row=>row.customer_id),...lane.map(row=>row.customer_id)]),
    selectByIds<{ id: string; operator_priority: boolean; field_agent_id: string | null; buyer_company: { legal_name: string } | null; proposed_entry_cents: number }>(raw,"applications","id, operator_priority, field_agent_id, buyer_company, proposed_entry_cents",pageIds),
    pageIds.length?raw.from("application_viewers").select("application_id,user_id,seen_at").in("application_id",pageIds).neq("user_id",user.id).gte("seen_at",new Date(clock()-VIEWER_WINDOW_MS).toISOString()).limit(200):Promise.resolve({data:[]}),
    selectByIds<{application_id:string;reason:string|null;created_at:string}>(client,"application_decisions","application_id, reason, created_at",lane.map(row=>row.id),"application_id",{action:"needs_information"}),
    selectByIds<{id:string;submitted_at:string|null}>(client,"applications","id, submitted_at",decisionsError ? [] : decidedToday.map(row=>row.application_id)),
    selectByIds<{id:string;name:string;phone:string|null;whatsapp:string|null}>(client,"stores","id, name, phone, whatsapp",[...pageRows,...lane].map(row=>row.store_id)),
    canCredit && pageRows.length ? client.rpc("store_credit_portfolios", { p_store_ids: [...new Set(pageRows.map(row => row.store_id))] }) : { data: null },
    canCredit && pageIds.length ? client.rpc("operator_customer_similarity_badges", { p_application_ids: pageIds }) : null,
  ]);
  const groupOf = new Map<string, string>();
  for (const row of (Array.isArray(similarity?.data) ? similarity.data as { application_id: string; group_id: string }[] : [])) {
    if (!groupOf.has(row.application_id)) groupOf.set(row.application_id, row.group_id);
  }
  const portfolioOf = new Map(((creditPortfolios ?? []) as { store_id: string; open_cents: number; limit_cents: number }[])
    .map(row => [row.store_id, row]));
  const storeById=new Map(visibleStores.map(store=>[store.id,store]));
  const customerOf=new Map(customerRows.map(row=>[row.id,row]));
  const contextOf=new Map(applicationContexts.map(row=>[row.id,row]));
  const viewerOf=new Map<string,string>();
  for (const view of (viewerRows ?? []) as {application_id:string;user_id:string}[]) if (!viewerOf.has(view.application_id)) viewerOf.set(view.application_id, operatorName.get(view.user_id) ?? "Alguém da equipe");
  const requestOf=new Map<string,{reason:string|null;created_at:string}>();
  for (const row of requestRows.sort((a,b)=>a.created_at.localeCompare(b.created_at))) requestOf.set(row.application_id,row);

  // Service hours (Brasília): outside them the queue shows a notice so stores' expectations stay right.
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const openNow = Boolean(settings) && (settings!.hours_days as number[]).includes(now.getDay()) && now.getHours() >= settings!.hours_start && now.getHours() < settings!.hours_end;
  const target = Number(settings?.response_target_minutes ?? 30);
  const pausedUntil = settings?.queue_paused_until && isFuture(settings.queue_paused_until) ? new Intl.DateTimeFormat("pt-BR", { timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(settings.queue_paused_until)) : null;
  const hrefFor = (key: string, page = 1) => {
    const search = new URLSearchParams();
    if (key !== "todos") search.set("filtro", key);
    if (ref) search.set("ref", ref); else if (rawQuery) search.set("q", rawQuery);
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
  // A saved filter never keeps the sealed CPF/CNPJ search: the reference expires. The other filters are saved.
  const savable = new URLSearchParams(currentHref.includes("?") ? currentHref.slice(currentHref.indexOf("?") + 1) : "");
  savable.delete("ref");
  const currentQuery = normalizeSavedQueueFilter(savable.toString());
  const queueReturn = hrefFor(filter.key, page);
  const totalOpen = result?.total_open ?? 0, lateCount = result?.late_count ?? 0;

  // Deadline gauge: first answer of each request decided today against the response target. An analyst answer
  // only counts once per request; late requests still waiting count as missed. Only today's decisions are read,
  // so a request first answered on another day and decided again today is counted as answered today.
  const submittedAt = new Map(firstSeen.map(row => [row.id, row.submitted_at]));
  const firstAnswer = new Map<string, number>();
  for (const decision of decidedToday) { const at = Date.parse(decision.created_at); if (!firstAnswer.has(decision.application_id) || at < firstAnswer.get(decision.application_id)!) firstAnswer.set(decision.application_id, at); }
  let onTime = 0;
  for (const [id, at] of firstAnswer) { const sent = submittedAt.get(id); if (sent && at - Date.parse(sent) <= target * 60_000) onTime += 1; }
  const answered = firstAnswer.size, graded = answered + lateCount;
  const deadlineUnavailable = Boolean(decisionsError || submissionsError || !settings || !result);
  const percent = !deadlineUnavailable && graded ? Math.round(onTime / graded * 100) : null;
  const mine = decidedToday.filter(row => row.operator_id === user.id);
  const byAction = (action: string) => mine.filter(row => row.action === action).length;
  const teamToday = answered;
  const mineToday = new Set(mine.map(row => row.application_id)).size;

  const rows = order === "espera" ? [...pageRows].sort((a, b) => Number(contextOf.get(b.id)?.operator_priority ?? false) - Number(contextOf.get(a.id)?.operator_priority ?? false)) : pageRows;
  const detailHref = (id: string) => `/operador/solicitacoes/${id}?queue_return=${encodeURIComponent(queueReturn)}`;
  const sequenceHref = (id: string) => `/operador/analise?id=${id}&queue_return=${encodeURIComponent(queueReturn)}`;
  const returnField = <input type="hidden" name="return_to" value={queueReturn} />;
  const checkedAt = result ? new Date(clock()).toISOString() : null;
  const assignOptions = <>{creditTeam.filter((member) => member.user_id !== user.id).map((member) => <option key={member.user_id} value={member.user_id}>{operatorName.get(member.user_id)}</option>)}</>;

  return <div className="page-content ob-page">
    <div className="ob-hello">
      <h1>Fila de análise</h1>
      <div className="ob-acts">
        {canCredit && <form action={claimNextApplication}>{returnField}<button className="qb-btn is-dark" type="submit"><Play size={14} aria-hidden="true" />Pegar a próxima</button></form>}
        {(openCounts.aguardando ?? 0) > 0 && <Link className="ob-btn" href={`/operador/analise?queue_return=${encodeURIComponent(queueReturn)}`}>{canCredit ? "Analisar em sequência" : "Consultar em sequência"}</Link>}
      </div>
    </div>
    {params["sem-permissao"] && <div className="form-error" role="alert">Seu papel não permite abrir aquela página. Fale com um administrador.</div>}
    {params.meta && <div className="info-banner" role="status">Meta de resposta salva.</div>}
    {params.salvo === "1" && <div className="info-banner" role="status">Filtro salvo.</div>}
    {params.removido === "1" && <div className="info-banner" role="status">Filtro removido.</div>}
    {params.atribuida && <div className="info-banner" role="status">Atribuição registrada ({Number(params.atribuida) || 1} ficha(s)).</div>}
    {params.vazia && <div className="info-banner" role="status">Nenhuma ficha livre para pegar agora.</div>}
    {params.erro === "filtro" && <div className="form-error" role="alert">Não foi possível salvar ou remover. Confira o nome, o limite de 10 filtros e a conexão.</div>}
    {params.erro === "meta" && <div className="form-error" role="alert">Não foi possível salvar a meta (use de 5 a 1440 minutos; só administradores).</div>}
    {params.erro === "pausa" && <div className="form-error" role="alert">Não foi possível pausar a fila (só analistas e administradores).</div>}
    {params.erro === "selecao" && <div className="form-error" role="alert">Marque ao menos uma ficha para atribuir.</div>}
    {params.erro === "atribuir" && <div className="form-error" role="alert">Não foi possível atribuir (só analistas e administradores, e a pessoa precisa ser analista ativa).</div>}
    {params.erro === "prioridade" && <div className="form-error" role="alert">Não foi possível mudar a prioridade da ficha.</div>}
    {params.erro === "distribuicao" && <div className="form-error" role="alert">Não foi possível mudar a distribuição automática (só administradores).</div>}
    {pausedUntil && <p className="info-banner" role="status">Fila pausada até {pausedUntil}.{settings?.queue_pause_message && ` ${settings.queue_pause_message}`}</p>}
    {lateCount > 0 && <div className="form-error" role="alert">{lateCount} ficha(s) passaram da meta de {target} min sem resposta{(result?.late_waiting_count??0)>0 ? ", com cliente esperando na loja" : ""}.</div>}

    <div className="qb-hero">
      <section className="ob-card qb-board om-rise" aria-labelledby="board-title">
        <div className="ob-head"><div><h2 id="board-title">Fichas na fila</h2>{result && <p>{result.count} {result.count === 1 ? "ficha" : "fichas"} neste filtro</p>}</div><div className="ob-quiet">{checkedAt ? <>Lista atualizada em <time dateTime={checkedAt}>{formatDateTime(checkedAt)}</time></> : "Atualização da lista indisponível"}<br />Consulta automática a cada 30 s</div></div>
        <SearchForm key={currentHref} to="/operador/fila" className="ob-work-filters" role="search">
          <div className="ob-list-tools">
            <label className="ob-list-field ob-list-search" htmlFor="queue-search">Buscar ficha
              <input id="queue-search" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente, protocolo ou loja" />
            </label>
            <label className="ob-list-field" htmlFor="queue-stage">Etapa
              <select id="queue-stage" name="filtro" defaultValue={filter.key}>
                {FILTERS.map((item) => <option key={item.key} value={item.key}>{item.label}{result && " (" + (counts[item.key] ?? 0) + ")"}</option>)}
              </select>
            </label>
            <button className="ob-btn is-dark" type="submit">Aplicar</button>
          </div>
          <details className="qb-filters" open={Boolean(storeFilter || params.min || params.max || params.minhas || order !== "espera")}>
            <summary className="disclosure-button">Mais filtros</summary>
            <div className="filter-drawer">
              <label className="filter-drawer-field" htmlFor="queue-store">Loja<select id="queue-store" name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{(storeList ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
              <label className="filter-drawer-field is-amount" htmlFor="queue-min">Valor mínimo<input id="queue-min" name="min" inputMode="decimal" defaultValue={params.min ?? ""} placeholder="R$ 0,00" /></label>
              <label className="filter-drawer-field is-amount" htmlFor="queue-max">Valor máximo<input id="queue-max" name="max" inputMode="decimal" defaultValue={params.max ?? ""} placeholder="R$ 0,00" /></label>
              <label className="filter-drawer-field" htmlFor="queue-order">Ordenar por<select id="queue-order" name="ordem" defaultValue={order}>{Object.entries(ORDER).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
              <label className="filter-drawer-check"><input type="checkbox" name="minhas" value="1" defaultChecked={Boolean(params.minhas)} /> Só as minhas</label>
            </div>
          </details>
        </SearchForm>
        {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
        {!result && <ErrorNote retry>Não foi possível carregar a fila. Atualize a página.</ErrorNote>}
        {similarity?.error && <p className="ob-quiet" role="status">Sinais de cadastros parecidos indisponíveis.</p>}
        {result?.count === 0 && <div className="qb-empty"><ShieldCheck size={30} aria-hidden="true" /><strong>{totalOpen === 0 ? "Fila zerada" : "Nenhuma ficha neste filtro"}</strong><span>{totalOpen === 0 ? "As próximas fichas enviadas pelas lojas aparecem aqui." : "Ajuste a busca ou limpe os filtros da fila."}</span>{currentHref !== "/operador/fila" && <Link className="qb-btn" href="/operador/fila">Limpar filtros</Link>}</div>}
        {rows.length > 0 && <>
          {canCredit && <form className="qb-bar" id="queue-bulk" action={assignFromQueue}>{returnField}
            <label className="screen-reader-only" htmlFor="bulk-user">Atribuir fichas selecionadas a</label>
            <select id="bulk-user" name="user_id" defaultValue="me"><option value="me">A mim</option>{assignOptions}<option value="">Remover atribuição</option></select>
            <button className="qb-btn" type="submit">Atribuir selecionadas</button></form>}
          <div className="qb-head-row" aria-hidden="true"><span>Cliente · loja</span><span>Valor</span><span>Espera</span><span>Etapa</span><span /></div>
          <ul className="qb-flights om-stagger">{rows.map((row) => {
            const customer = customerOf.get(row.customer_id), store = storeById.get(row.store_id);
            const sentAt = row.submitted_at ?? row.created_at;
            const waited = (clock() - Date.parse(sentAt)) / 60_000;
            const left = target - waited;
            const inStore = row.customer_waiting && row.status === "submitted";
            const sla = row.status !== "submitted" ? null : left <= 0 ? { tone: "is-late", text: `Atrasada há ${Math.max(1, Math.round(-left))} min` } : left <= target * .3 ? { tone: "is-near", text: `${Math.ceil(left)} min para estourar` } : { tone: "is-ok", text: `${Math.ceil(left)} min de folga` };
            const context = contextOf.get(row.id);
            const portfolio = portfolioOf.get(row.store_id);
            const aboveStoreLimit = portfolio && context && portfolio.open_cents + row.proposed_sale_amount_cents - context.proposed_entry_cents > portfolio.limit_cents;
            const title = context?.buyer_company?.legal_name ?? row.customer_name;
            const priority = context?.operator_priority ?? false, viewer = viewerOf.get(row.id);
            const phone = digits(store?.phone) || digits(store?.whatsapp);
            const analyzable = row.status === "submitted" || row.status === "in_review";
            const canDecide = canCredit && analyzable && (isAdmin || !row.assigned_to || row.assigned_to === user.id);
            const waitingForStore = row.status === "needs_information";
            const rowAction = canDecide ? row.status === "in_review" ? "Continuar análise" : "Analisar" : waitingForStore ? "Ver pendência" : "Abrir ficha";
            const rowHref = canDecide ? sequenceHref(row.id) : detailHref(row.id) + (waitingForStore ? "#pendencia" : "");
            const similarityGroup = groupOf.get(row.id);
            return <li key={row.id} className={`qb-flight${inStore ? " is-hot" : ""}`}>
              <div className="qb-who">
                {canCredit && <label className="qb-pick"><input type="checkbox" form="queue-bulk" name="application_id" value={row.id} /><span className="screen-reader-only">Selecionar {title}</span></label>}
                <div className="min-w-0"><Link href={detailHref(row.id)} className="qb-name">{title}</Link>
                  <small>{row.store_name} · {row.protocol}</small>
                  <span className="qb-tags">
                    {inStore && <span className="qb-tag">Cliente na loja</span>}
                    {context?.buyer_company && <span className="qb-tag">Empresa compradora</span>}
                    {context?.field_agent_id && <span className="qb-tag">Equipe de rua</span>}
                    <span className="qb-tag">{row.assigned_to === user.id ? "Com você" : row.assigned_to ? `Com ${operatorName.get(row.assigned_to) ?? "outra pessoa"}` : "Sem responsável"}</span>
                    {sla && <span className={`qb-tag ${sla.tone}${sla.tone === "is-late" ? " om-breathe" : ""}`}>{sla.text}</span>}
                    {viewer && <span className="qb-tag is-lock"><Eye size={12} aria-hidden="true" /> {viewer} está vendo</span>}
                    {priority && <span className="qb-tag">Prioridade</span>}
                    {AI_TAG[row.recommendation ?? ""] && <span className="qb-tag">{AI_TAG[row.recommendation ?? ""]}</span>}
                    {aboveStoreLimit && <span className="qb-tag">Acima do teto da loja</span>}
                    {similarityGroup && <Link className="qb-tag table-link" href={customerComparisonHref(similarityGroup, row.id)}>Cadastro parecido</Link>}
                  </span></div>
              </div>
              <div><span className="screen-reader-only">Valor da venda: </span><b>{formatCents(row.proposed_sale_amount_cents)}</b><small>{row.proposed_installment_count} × {formatCents(row.proposed_installment_cents)} · {frequencyLabel(row.proposed_payment_frequency)}</small></div>
              <div><span className="screen-reader-only">Tempo de espera: </span>{sla && <div className={`qb-track${sla.tone === "is-late" ? " is-late" : ""}`} aria-hidden="true"><i className="om-grow" style={{ width: `${Math.max(0, Math.min(100, Math.round(waited / target * 100)))}%` }} /></div>}<small>{waitLabel(sentAt)}</small></div>
              <div><span className="screen-reader-only">Etapa: </span><small>{APPLICATION_STATUS_LABELS[row.status] ?? row.status}</small></div>
              <div className="qb-acts">
              <Link href={rowHref} className={`qb-open${canDecide ? " is-dark" : ""}`} aria-label={`${rowAction}: ${title}, ${row.protocol}`}>{rowAction}</Link>
              {(canCredit || phone.length >= 10 || customer && !context?.buyer_company) && (
                <ActionMenu label="Mais opções" title={title}>
                  {canCredit && <form className="qb-assignment" action={assignFromQueue}>{returnField}
                    <input type="hidden" name="application_id" value={row.id} />
                    <label htmlFor={"assign-" + row.id}>Atribuir ficha a</label>
                    <select id={"assign-" + row.id} name="user_id" defaultValue={row.assigned_to === user.id ? "me" : row.assigned_to ?? "me"}>
                      <option value="me">A mim</option>{assignOptions}<option value="">Ninguém</option>
                    </select>
                    <button className="button-secondary" type="submit">Atribuir</button>
                  </form>}
                  {canDecide && <Link className="button-secondary" href={detailHref(row.id) + "&pedir=documentos#analise"}>Pedir documentos</Link>}
                  {canCredit && <form action={setApplicationPriority}>{returnField}<input type="hidden" name="application_id" value={row.id} /><button className="button-secondary" type="submit" name="priority" value={priority ? "0" : "1"}>{priority ? "Tirar prioridade" : "Dar prioridade"}</button></form>}
                  {phone.length >= 10 && <a className="button-secondary" href={"tel:+55" + phone.replace(/^55(?=\d{10,11}$)/, "")}>Ligar para a loja</a>}
                  {customer && !context?.buyer_company && <Link className="button-secondary" href={cpfHref(customer.cpf)}>Histórico do CPF</Link>}
                </ActionMenu>
              )}
              </div>
            </li>;
          })}</ul>
          <ListPagination page={page} count={result?.count ?? 0} pageSize={QUEUE_PAGE_SIZE} href={(n) => hrefFor(filter.key, n)} label="Paginação da fila" />
        </>}
      </section>
      <aside className="qb-side" aria-label="Indicadores e controles da fila">
        <section className="ob-card qb-gauge om-rise" aria-labelledby="queue-sla-title">
          <h2 id="queue-sla-title" className="ob-label">Respondidas no prazo hoje</h2>
          <svg viewBox="0 0 220 130" aria-hidden="true">
            <path d="M20 120 A90 90 0 0 1 200 120" stroke="var(--surface-soft)" strokeWidth="16" fill="none" strokeLinecap="round" />
            <path className="om-draw" style={{ "--om-to": 1000 - (percent ?? 0) * 10 } as CSSProperties} d="M20 120 A90 90 0 0 1 200 120" stroke="var(--ink)" strokeWidth="16" fill="none" strokeLinecap="round" pathLength={1000} />
          </svg>
          <div className="qb-gauge-val">{percent === null ? "—" : <CountUp value={percent} format="percent" />}</div>
          <span className="ob-label">Meta de 1ª resposta em {target} min</span>
          <small>{deadlineUnavailable ? "Indicadores de prazo indisponíveis." : percent === null ? "Nenhuma ficha respondida hoje." : `${onTime} de ${graded} dentro da meta.`}</small>
          <dl className="qb-gauge-facts">
            <div><dt>Respondidas hoje</dt><dd>{decisionsError ? "—" : answered}</dd></div>
            <div><dt>Atrasadas esperando</dt><dd className={lateCount ? "is-late" : undefined}>{result ? lateCount : "—"}</dd></div>
            <div><dt>Decididas pela equipe</dt><dd>{decisionsError ? "—" : teamToday}</dd></div>
            <div><dt>Por você</dt><dd>{decisionsError ? "—" : mineToday}</dd></div>
          </dl>
        </section>
        <details className="ob-card qb-settings" open={Boolean(params.pausa || params.meta || ["pausa", "meta", "distribuicao"].includes(params.erro ?? ""))}>
          <summary className="qb-btn"><span>Controles da fila</span><ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="qb-bar">
            <QueueLive count={totalOpen} />
            {canCredit && <ModalAction label="Avisar lojas (pausa)" title="Pausar a fila" triggerClassName="qb-btn"><form action={setQueuePause} className="target-form">
              <label htmlFor="pause-minutes">Pausar a fila (avisa as lojas)</label>
              <select id="pause-minutes" name="minutes" defaultValue="0"><option value="0">{pausedUntil ? "Retomar agora" : "Sem pausa"}</option><option value="15">15 min</option><option value="30">30 min</option><option value="60">1 hora</option><option value="120">2 horas</option></select>
              <input name="message" maxLength={200} placeholder="Motivo (ex.: almoço)" aria-label="Motivo da pausa" />
              <button className="button-primary" type="submit">Aplicar</button></form></ModalAction>}
            {isAdmin && <ModalAction label={`Meta de resposta: ${target} min`} title="Meta de resposta" triggerClassName="qb-btn"><form action={saveResponseTarget} className="target-form">
              <label htmlFor="response-target">Meta de resposta (minutos)</label>
              <input id="response-target" name="minutes" type="number" min={5} max={1440} defaultValue={target} />
              <button className="button-primary" type="submit">Salvar meta</button></form></ModalAction>}
            {isAdmin && <form action={setAutoAssign}>{returnField}<input type="hidden" name="enabled" value={autoAssign ? "0" : "1"} />
              <button type="submit" role="switch" aria-checked={autoAssign} className={`qb-toggle${autoAssign ? " is-on" : ""}`}><i aria-hidden="true" />Distribuição automática</button></form>}
          </div>
        </details>
      </aside>
    </div>

    <div className="qb-lanes om-stagger">
      <section className="qb-lane" aria-labelledby="lane-store"><header><span id="lane-store">Aguardando a loja</span><span>{openCounts.informacao ?? 0}</span></header>
        {lane.length > 0 ? lane.map((item) => { const ask = requestOf.get(item.id); return <Link key={item.id} className="qb-ticket" href={`${detailHref(item.id)}#pendencia`}><b>{customerOf.get(item.customer_id)?.full_name ?? "Cliente"}</b><small>{storeById.get(item.store_id)?.name} · {ask?.reason || "Pedido de informação"}</small>{ask && <small>{waitLabel(ask.created_at)}</small>}</Link>; })
          : <div className="qb-empty">Pedidos de documento aparecem aqui até a loja responder.</div>}
        {(openCounts.informacao ?? 0) > lane.length && <Link className="qb-btn" href={hrefFor("informacao")}>Ver todas ({openCounts.informacao})</Link>}
      </section>
      <section className="qb-lane" aria-labelledby="lane-prod"><header><span id="lane-prod">Sua produção hoje</span></header>
        {decisionsError ? <ErrorNote retry>Não foi possível carregar a produção de hoje.</ErrorNote> : <div className="qb-prod"><div className="ob-ring" style={{ "--v": teamToday ? Math.round(mineToday / teamToday * 100) : 0 } as CSSProperties}><span><CountUp value={stats ? Number(stats.today) : mineToday} /><small>decididas</small></span></div>
          <div className="ob-label"><b>{byAction("approved")}</b> aprovadas · <b>{byAction("needs_information")}</b> ajustes · <b>{byAction("rejected")}</b> recusadas<br />tempo médio {stats?.avg_minutes_week != null ? `${Number(stats.avg_minutes_week)} min` : "—"} (7 dias)<br />{stats ? Number(stats.week) : 0} em 7 dias · {totalOpen} abertas agora<br />Anel: sua parte das {teamToday} fichas decididas pela equipe hoje.</div></div>}
      </section>
      <section className="qb-lane" aria-labelledby="lane-filters"><header><span id="lane-filters">Filtros salvos</span><span>{savedFilters?.length ?? 0}/10</span></header>
        <div className="ob-quiet">{!settings ? "Horário de atendimento indisponível." : openNow ? `Horário de atendimento: ${settings.hours_start}h às ${settings.hours_end}h.` : "Fora do horário: as lojas veem que a análise pode levar mais tempo."}</div>
        <details className="queue-admin" open={Boolean(params.salvo || params.removido || params.erro === "filtro" || savedFiltersError)}>
          <summary className="qb-btn"><span>Gerenciar filtros</span><ChevronDown size={16} aria-hidden="true" /></summary>
          {savedFiltersError ? <p className="form-error mt-3" role="alert">Não foi possível carregar os filtros salvos.</p> : <>
            {savedFilters?.length ? <ul className="qb-saved mt-3">{savedFilters.map((saved) => {
              const query = normalizeSavedQueueFilter(saved.query);
              return <li key={saved.id}>
                {query === null
                  ? <span className="text-muted">{saved.name} (filtro inválido)</span>
                  : <Link className="ob-chip" href={query ? "/operador/fila?" + query : "/operador/fila"}>{saved.name}</Link>}
                <form action={deleteQueueFilter}>
                  <input type="hidden" name="id" value={saved.id} />
                  <input type="hidden" name="query" value={currentQuery ?? ""} />
                  <button className="qb-act" type="submit" aria-label={"Remover filtro " + saved.name}><Trash2 size={14} /><span className="screen-reader-only">Remover</span></button>
                </form>
              </li>;
            })}</ul> : <p className="ob-quiet mt-3">Nenhum filtro salvo.</p>}
            {savedFilters && savedFilters.length >= 10
              ? <p className="ob-quiet mt-3">Limite de 10 filtros por operador.</p>
              : currentQuery === null
                ? <p className="ob-quiet mt-3">Este conjunto de filtros excede o limite salvo de 300 caracteres.</p>
                : <form action={saveQueueFilter} className="target-form mt-3">
                  <label className="screen-reader-only" htmlFor="saved-queue-filter-name">Nome do filtro</label>
                  <input id="saved-queue-filter-name" name="name" required maxLength={40} aria-label="Nome do filtro" placeholder="Ex.: minhas acima de R$ 2 mil" />
                  <input type="hidden" name="query" value={currentQuery} />
                  <button className="qb-btn" type="submit">+ Salvar filtros atuais</button>
                </form>}
          </>}
        </details>
      </section>
    </div>
  </div>;
}
