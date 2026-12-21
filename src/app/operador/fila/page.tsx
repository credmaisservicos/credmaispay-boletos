import { cpfHref, searchTerm } from "@/lib/security/document-ref.mjs";
import { customerComparisonHref } from "@/lib/operator/customer-similarity";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { Icon } from "@/components/op/icon";
import { AdminAlert, AdminBadge, AdminEmpty, AdminMetric, AdminMetrics, AdminPagination, AdminPanel, AdminScreen, AdminWorkspace } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { AdminQueryForm } from "@/components/operator/admin-query-form";
import { saveResponseTarget } from "@/app/actions/operator-tools";
import { deleteQueueFilter, saveQueueFilter } from "@/app/actions/operator-saved-filters";
import { assignFromQueue, claimNextApplication, setApplicationPriority, setAutoAssign } from "@/app/actions/credit-queue";
import { setQueuePause } from "@/app/actions/wave2";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { loadOperatorQueue } from "@/lib/operator/load-queue";
import { operatorCan } from "@/lib/operator/permissions";
import { APPLICATION_STATUS_LABELS, formatCents, waitLabel } from "@/lib/ui/labels";
import { parseMoneyCents } from "@/lib/ui/money";
import { normalizeSavedQueueFilter } from "@/lib/operator/saved-queue-filter";
import "./operator-queue.css";

const clock = () => Date.now();
const isFuture = (iso: string) => Date.parse(iso) > clock();
const QUEUE_PAGE_SIZE = 40;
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

const QUEUE_ERRORS: Record<string, string> = {
  reservar: "Não foi possível pegar a próxima ficha. Atualize a fila e tente novamente.",
  filtro: "Não foi possível salvar ou remover o filtro. Confira o limite de 10 filtros.",
  meta: "A meta deve ficar entre 5 e 1440 minutos.",
  pausa: "Não foi possível atualizar a pausa da fila.",
  selecao: "Marque ao menos uma ficha para atribuir.",
  atribuir: "A atribuição falhou. Confira se a pessoa tem papel de analista ativo.",
  prioridade: "Não foi possível mudar a prioridade da ficha.",
  distribuicao: "Não foi possível mudar a distribuição automática.",
};

export default async function OperatorQueuePage({ searchParams }: { searchParams: Promise<{ filtro?: string; q?: string; loja?: string; min?: string; max?: string; minhas?: string; ordem?: string; pagina?: string; "sem-permissao"?: string; meta?: string; erro?: string; pausa?: string; salvo?: string; removido?: string; atribuida?: string; vazia?: string; ref?: string }> }) {
  const context = await requireOperator();
  const { user, membership } = context;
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
  const { settings, storeList, storesError, savedFilters, savedFiltersError, stats, decidedToday, decisionsError,
    result, pageRows, page, counts, openCounts, autoAssign, operatorName, creditTeam, lane, firstSeen, submissionsError,
    groupOf, similarityError, portfolioOf, storeById, customerOf, contextOf, viewerOf, requestOf } = await loadOperatorQueue(context, {
    requestedPage, filter: filter.key, rawQuery, storeFilter, minCents, maxCents, mine: Boolean(params.minhas), order,
  });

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
  const assignOptions = <>{creditTeam.filter((member) => member.user_id !== user.id).map((member) => <option key={member.user_id} value={member.user_id}>{operatorName.get(member.user_id)}</option>)}</>;
  return <AdminScreen><div className="credit-queue-page">
    {canCredit && <form id="queue-claim" action={claimNextApplication} hidden>{returnField}</form>}
    <div className="screen-head"><div className="titles"><h1>Fila de análise</h1><div className="lede">Solicitações de crédito esperando decisão. {result ? `${totalOpen} abertas · meta de ${target} min` : "Fila indisponível"}</div></div><div className="head-actions">
      {canCredit && <button className="btn btn-primary" type="submit" form="queue-claim"><Icon name="play" size={15} />Pegar próxima</button>}
      <Link className="btn" href={`/operador/analise?queue_return=${encodeURIComponent(queueReturn)}`}><Icon name="layers" size={15} />{canCredit ? "Analisar sequência" : "Consultar sequência"}</Link>
      <Link className="btn" href="/operador/solicitacoes"><Icon name="file" size={15} />Solicitações</Link>
      <Link className="btn btn-ghost" href={currentHref}><Icon name="refresh" size={15} />Atualizar</Link>
    </div></div>
    {params["sem-permissao"] && <AdminAlert tone="danger">Seu papel não permite abrir aquela página. Fale com um administrador.</AdminAlert>}
    {params.meta && <AdminAlert tone="success">Meta de resposta salva.</AdminAlert>}
    {params.salvo === "1" && <AdminAlert tone="success">Filtro salvo.</AdminAlert>}
    {params.removido === "1" && <AdminAlert tone="success">Filtro removido.</AdminAlert>}
    {params.atribuida && <AdminAlert tone="success">Atribuição registrada ({Number(params.atribuida) || 1} ficha(s)).</AdminAlert>}
    {params.vazia && <AdminAlert tone="info">Nenhuma ficha livre para pegar agora.</AdminAlert>}
    {params.erro && QUEUE_ERRORS[params.erro] && <AdminAlert tone="danger">{QUEUE_ERRORS[params.erro]}</AdminAlert>}
    {pausedUntil && <AdminAlert tone="warning">Fila pausada até {pausedUntil}.{settings?.queue_pause_message ? ` ${settings.queue_pause_message}` : ""}</AdminAlert>}
    {lateCount > 0 && <AdminAlert tone="danger">{lateCount} ficha(s) passaram da meta de {target} min sem resposta{(result?.late_waiting_count ?? 0) > 0 ? ", incluindo cliente aguardando na loja" : ""}.</AdminAlert>}

    <AdminMetrics>
      <AdminMetric label="Fichas abertas" value={totalOpen} hint={result ? `${result.count} neste filtro` : "Fila indisponível"} />
      <AdminMetric label="Cliente na loja" value={openCounts["na-loja"] ?? 0} hint="Atenda primeiro" />
      <AdminMetric label="Fora do prazo" value={result ? lateCount : "—"} hint={`Meta de ${target} min`} />
      <AdminMetric label="Respondidas no prazo" value={percent === null ? "—" : `${percent}%`} hint={percent === null ? "Sem dados suficientes" : `${onTime} de ${graded}`} />
    </AdminMetrics>

    <AdminWorkspace filters={<AdminPanel title="Filtros" className="a2-filter-panel">
        <AdminQueryForm to="/operador/fila" name="q" value={rawQuery} placeholder="Buscar cliente, CPF, protocolo ou loja" hidden={{ ...(filter.key !== "todos" ? { filtro: filter.key } : {}) }}>
          <div className="a2-queue-filters">
            <label>Loja<select name="loja" defaultValue={storeFilter}><option value="">Todas</option>{(storeList ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
            <label>Valor mínimo<input name="min" inputMode="decimal" defaultValue={params.min ?? ""} placeholder="R$ 0,00" /></label>
            <label>Valor máximo<input name="max" inputMode="decimal" defaultValue={params.max ?? ""} placeholder="R$ 0,00" /></label>
            <label>Ordenar<select name="ordem" defaultValue={order}>{Object.entries(ORDER).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="a2-check-field"><input type="checkbox" name="minhas" value="1" defaultChecked={Boolean(params.minhas)} /> Só as minhas</label>
            <button className="a2-button is-secondary" type="submit">Aplicar filtros</button>
            {currentHref !== "/operador/fila" && <Link href={hrefFor(filter.key)} className="a2-text-link">Limpar</Link>}
          </div>
        </AdminQueryForm>
      </AdminPanel>} aside={<>
        <AdminPanel title="Prazo de resposta" description={deadlineUnavailable ? "Indicadores indisponíveis." : percent === null ? "Ainda sem fichas respondidas hoje." : `${onTime} de ${graded} respostas dentro da meta hoje.`}>
          <strong className="a2-queue-percent">{percent === null ? "—" : `${percent}%`}</strong>
          <p className="a2-helptext">Meta: primeira resposta em {target} min. {lateCount} aguardando fora do prazo.</p>
          <div className="a2-stat-rows"><span>Respondidas hoje <b>{decisionsError ? "—" : answered}</b></span><span>Decididas por você <b>{decisionsError ? "—" : mineToday}</b></span><span>Equipe hoje <b>{decisionsError ? "—" : teamToday}</b></span></div>
        </AdminPanel>
        <AdminPanel title="Controles da fila" description={pausedUntil ? `Pausada até ${pausedUntil}` : openNow ? `Atendimento hoje: ${settings?.hours_start}h–${settings?.hours_end}h` : "Fora do horário de atendimento"}>
          {canCredit && <details className="a2-control-disclosure"><summary>Pausar ou retomar fila</summary><form action={setQueuePause}>
            <label>Período<select name="minutes" defaultValue="0"><option value="0">{pausedUntil ? "Retomar agora" : "Sem pausa"}</option><option value="15">15 min</option><option value="30">30 min</option><option value="60">1 hora</option><option value="120">2 horas</option></select></label>
            <label>Motivo (opcional)<input name="message" maxLength={200} placeholder="Ex.: pausa de almoço" /></label><AdminSubmit>Aplicar</AdminSubmit>
          </form></details>}
          {isAdmin && <details className="a2-control-disclosure"><summary>Meta: {target} minutos</summary><form action={saveResponseTarget}><label>Minutos<input name="minutes" type="number" min={5} max={1440} defaultValue={target} /></label><AdminSubmit>Salvar meta</AdminSubmit></form></details>}
          {isAdmin && <form action={setAutoAssign} className="a2-switch-form">{returnField}<input type="hidden" name="enabled" value={autoAssign ? "0" : "1"} /><button type="submit" role="switch" aria-checked={autoAssign} className="a2-switch"><span>{autoAssign ? "Ativa" : "Desativada"}</span> Distribuição automática</button></form>}
        </AdminPanel>
    </>}>
      <AdminPanel title="Fichas na fila" description={result ? `${result.count} resultado(s) · prioridade, espera e prazo` : "Não foi possível carregar os resultados."} className="a2-queue-results">
        <nav className="tabs" aria-label="Etapa da fila">{FILTERS.map((item) => <Link className={`tab${item.key === filter.key ? " active" : ""}`} key={item.key} href={hrefFor(item.key)} aria-current={item.key === filter.key ? "page" : undefined}>{item.label}<span className="t-count">{result ? counts[item.key] ?? 0 : "—"}</span></Link>)}</nav>
        {storesError && <AdminAlert tone="warning">As opções de loja não carregaram.</AdminAlert>}
        {similarityError && <AdminAlert tone="warning">Os sinais de cadastros parecidos estão indisponíveis.</AdminAlert>}
        {!result && <AdminAlert tone="danger">Não foi possível carregar a fila. Atualize a página para tentar novamente.</AdminAlert>}
        {result?.count === 0 && <AdminEmpty title={totalOpen === 0 ? "Fila zerada" : "Nenhuma ficha neste filtro"} description={totalOpen === 0 ? "As próximas fichas enviadas pelas lojas aparecem aqui." : "Ajuste os filtros ou volte para todos os itens."} action={currentHref !== "/operador/fila" ? <Link href="/operador/fila">Limpar filtros</Link> : undefined} />}
        {rows.length > 0 && <>
          {canCredit && <form className="toolbar" id="queue-bulk" action={assignFromQueue}>{returnField}
            <label htmlFor="bulk-user">Atribuir selecionadas</label><select id="bulk-user" name="user_id" defaultValue="me"><option value="me">A mim</option>{assignOptions}<option value="">Remover atribuição</option></select>
            <AdminSubmit className="is-secondary">Aplicar</AdminSubmit>
          </form>}
          <ul className="a2-record-list">{rows.map((row) => {
            const customer = customerOf.get(row.customer_id), store = storeById.get(row.store_id);
            const sentAt = row.submitted_at ?? row.created_at;
            const waited = (clock() - Date.parse(sentAt)) / 60_000;
            const left = target - waited;
            const inStore = row.customer_waiting && row.status === "submitted";
            const sla = row.status !== "submitted" ? null : left <= 0 ? { tone: "danger" as const, text: `Atrasada há ${Math.max(1, Math.round(-left))} min` } : left <= target * .3 ? { tone: "warning" as const, text: `${Math.ceil(left)} min para vencer` } : { tone: "success" as const, text: `${Math.ceil(left)} min restantes` };
            const context = contextOf.get(row.id), portfolio = portfolioOf.get(row.store_id);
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
            return <li key={row.id} className={`a2-queue-row${inStore ? " is-waiting" : ""}${canCredit ? " has-select" : ""}`}>
              {canCredit && <label className="a2-row-select"><input type="checkbox" form="queue-bulk" name="application_id" value={row.id} /><span className="screen-reader-only">Selecionar {title}</span></label>}
              <div className="a2-queue-person"><Link href={detailHref(row.id)}><strong>{title}</strong></Link><span>{row.store_name} · {row.protocol}</span><div className="a2-badge-row">
                {inStore && <AdminBadge tone="danger">Cliente na loja</AdminBadge>}{context?.buyer_company && <AdminBadge>Empresa</AdminBadge>}{context?.field_agent_id && <AdminBadge>Equipe de rua</AdminBadge>}
                <AdminBadge tone={row.assigned_to === user.id ? "info" : "neutral"}>{row.assigned_to === user.id ? "Com você" : row.assigned_to ? `Com ${operatorName.get(row.assigned_to) ?? "outra pessoa"}` : "Sem responsável"}</AdminBadge>
                {sla && <AdminBadge tone={sla.tone}>{sla.text}</AdminBadge>}{viewer && <AdminBadge><Icon name="eye" size={12} /> {viewer} está vendo</AdminBadge>}
                {priority && <AdminBadge tone="warning">Prioridade</AdminBadge>}{AI_TAG[row.recommendation ?? ""] && <AdminBadge tone="info">{AI_TAG[row.recommendation ?? ""]}</AdminBadge>}
                {aboveStoreLimit && <AdminBadge tone="warning">Acima do limite da loja</AdminBadge>}{similarityGroup && <Link className="a2-inline-link" href={customerComparisonHref(similarityGroup, row.id)}>Cadastro parecido</Link>}
              </div></div>
              <div className="a2-queue-offer"><span className="screen-reader-only">Valor da venda:</span><strong>{formatCents(row.proposed_sale_amount_cents)}</strong><span>{row.proposed_installment_count} × {formatCents(row.proposed_installment_cents)} · {frequencyLabel(row.proposed_payment_frequency)}</span></div>
              <div className="a2-queue-status"><span className="screen-reader-only">Etapa:</span><AdminBadge>{APPLICATION_STATUS_LABELS[row.status] ?? row.status}</AdminBadge><span className="screen-reader-only">Tempo de espera:</span><small>{waitLabel(sentAt)}</small></div>
              <div className="a2-queue-actions"><Link className={`a2-button${canDecide ? "" : " is-secondary"}`} href={rowHref}>{rowAction}</Link>
                {(canCredit || phone.length >= 10 || customer && !context?.buyer_company) && <details className="a2-row-menu"><summary>Mais</summary><div>
                  {canCredit && <form action={assignFromQueue}>{returnField}<input type="hidden" name="application_id" value={row.id} /><label htmlFor={`assign-${row.id}`}>Responsável</label><select id={`assign-${row.id}`} name="user_id" defaultValue={row.assigned_to === user.id ? "me" : row.assigned_to ?? "me"}><option value="me">A mim</option>{assignOptions}<option value="">Ninguém</option></select><AdminSubmit className="is-secondary">Atribuir</AdminSubmit></form>}
                  {canDecide && <Link href={detailHref(row.id) + "&pedir=documentos#analise"}>Pedir documentos</Link>}
                  {canCredit && <form action={setApplicationPriority}>{returnField}<input type="hidden" name="application_id" value={row.id} /><AdminSubmit className="is-secondary" name="priority" value={priority ? "0" : "1"}>{priority ? "Tirar prioridade" : "Dar prioridade"}</AdminSubmit></form>}
                  {phone.length >= 10 && <a href={`tel:+55${phone.replace(/^55(?=\d{10,11}$)/, "")}`}>Ligar para a loja</a>}
                  {customer && !context?.buyer_company && <Link href={cpfHref(customer.cpf)}>Histórico do CPF</Link>}
                </div></details>}
              </div>
            </li>;
          })}</ul>
          <AdminPagination page={page} count={result?.count ?? 0} pageSize={QUEUE_PAGE_SIZE} href={(nextPage) => hrefFor(filter.key, nextPage)} label="Páginas da fila" />
        </>}
      </AdminPanel>

    </AdminWorkspace>

    <div className="a2-queue-bottom">
      <AdminPanel title={`Aguardando a loja · ${openCounts.informacao ?? 0}`}>
        {lane.length ? <ul className="a2-compact-list">{lane.map((item) => { const ask = requestOf.get(item.id); return <li key={item.id}><Link href={`${detailHref(item.id)}#pendencia`}><strong>{customerOf.get(item.customer_id)?.full_name ?? "Cliente"}</strong><span>{storeById.get(item.store_id)?.name} · {ask?.reason || "Pedido de informação"}</span>{ask && <small>{waitLabel(ask.created_at)}</small>}</Link></li>; })}</ul> : <AdminEmpty title="Sem pedidos esperando a loja" />}
        {(openCounts.informacao ?? 0) > lane.length && <Link className="a2-text-link" href={hrefFor("informacao")}>Ver todos ({openCounts.informacao})</Link>}
      </AdminPanel>
      <AdminPanel title="Sua produção hoje">
        {decisionsError ? <AdminAlert tone="warning">Não foi possível carregar a produção de hoje.</AdminAlert> : <><strong className="a2-queue-percent">{stats ? Number(stats.today) : mineToday}</strong><div className="a2-helptext"><b>{byAction("approved")}</b> aprovadas · <b>{byAction("needs_information")}</b> ajustes · <b>{byAction("rejected")}</b> recusadas</div><p className="a2-helptext">Tempo médio: {stats?.avg_minutes_week != null ? `${Number(stats.avg_minutes_week)} min` : "—"} · {stats ? Number(stats.week) : 0} nos últimos 7 dias.</p></>}
      </AdminPanel>
      <AdminPanel title={`Filtros salvos · ${savedFilters?.length ?? 0}/10`}>
        {savedFiltersError ? <AdminAlert tone="warning">Não foi possível carregar os filtros.</AdminAlert> : <>
          {savedFilters?.length ? <ul className="a2-saved-filters">{savedFilters.map((saved) => { const query = normalizeSavedQueueFilter(saved.query); return <li key={saved.id}>
            {query === null ? <span>{saved.name} (inválido)</span> : <Link href={query ? `/operador/fila?${query}` : "/operador/fila"}>{saved.name}</Link>}
            <form action={deleteQueueFilter}><input type="hidden" name="id" value={saved.id} /><input type="hidden" name="query" value={currentQuery ?? ""} /><button type="submit" aria-label={`Remover filtro ${saved.name}`}><Trash2 size={14} /></button></form>
          </li>; })}</ul> : <p className="a2-helptext">Nenhum filtro salvo.</p>}
          {savedFilters && savedFilters.length >= 10 ? <p className="a2-helptext">Limite de 10 filtros atingido.</p> : currentQuery === null ? <p className="a2-helptext">Este conjunto de filtros é longo demais para salvar.</p> : <form action={saveQueueFilter} className="a2-save-filter"><label>Nome do filtro<input name="name" required maxLength={40} placeholder="Ex.: minhas fichas" /></label><input type="hidden" name="query" value={currentQuery} /><AdminSubmit className="is-secondary">Salvar filtros atuais</AdminSubmit></form>}
        </>}
      </AdminPanel>
    </div>
  </div></AdminScreen>;
}
