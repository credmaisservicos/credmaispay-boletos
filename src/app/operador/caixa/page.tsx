import type { ReactNode } from "react";
import Link from "next/link";
import { AlarmClock, ArrowRight, Banknote, CheckCircle2, Clock3, FileText, Headset, LifeBuoy, MessagesSquare, Play, Scale, Search, ShieldAlert, Undo2 } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { SearchForm } from "@/components/search-form";
import { ListPagination } from "@/components/list-pagination";
import { InboxLive } from "@/components/operator/inbox-live";
import { remindInboxItem, snoozeInboxItem, takeInboxItem, toggleRoutine, wakeInboxItem } from "@/app/actions/inbox";
import { QUICK_TIMES } from "@/lib/operator/quick-times";
import { heartbeatProblems, type Heartbeat } from "@/lib/health";
import { aiReviewConfigured } from "@/lib/ai/credit-review";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { RECONCILIATION_KINDS, type ReconciliationRow } from "@/lib/operator/reconciliation";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime, formatDay, waitLabel } from "@/lib/ui/labels";
import "./inbox.css";

type Item = { key: string; group: string; kind: string; icon: ReactNode; title: string; detail: string; at: string; href: string; action: string; storeId?: string; applicationId?: string; owner?: string; deadline?: string };
type Params = { tipo?: string; q?: string; ordem?: string; pagina?: string; loja?: string; naloja?: string; adiados?: string; erro?: string; adiado?: string; voltou?: string; rotina?: string; lembrete?: string; pego?: string };
const ROUTINE = [
  { item: "fila", href: "/operador/fila", label: "Fila de análise", hint: "solicitações aguardando decisão" },
  { item: "antecipacoes", href: "/operador/repasses", label: "Antecipações", hint: "a loja recebe em até 24 h" },
  { item: "conciliacao", href: "/operador/conciliacao", label: "Conciliação", hint: "banco × sistema" },
  { item: "cobranca", href: "/operador/cobranca-hoje", label: "Cobrança de hoje", hint: "vencidas e promessas" },
] as const;
const FLASH: Record<string, string> = { adiado: "Item adiado. Ele volta para a caixa no horário escolhido.", voltou: "Item de volta na caixa.", lembrete: "Lembrete criado em Meus lembretes.", pego: "Item atribuído a você.", rotina: "Rotina atualizada." };
const ERRORS: Record<string, string> = { adiar: "Não foi possível adiar o item.", rotina: "Não foi possível salvar a rotina.", lembrete: "Não foi possível criar o lembrete.", pegar: "Não foi possível atribuir: confira seu perfil ou se o item ainda está aberto." };
const GROUPS: Record<string, string> = { analise: "Análise", lojas: "Lojas", clientes: "Clientes", dinheiro: "Financeiro", comercial: "Comercial", meus: "Meus lembretes" };
const PAGE_SIZE = 30;
const AGES = [{ key: "1h", label: "até 1 h", max: 3_600_000 }, { key: "6h", label: "1–6 h", max: 21_600_000 }, { key: "24h", label: "6–24 h", max: 86_400_000 }, { key: "2d", label: "1–2 d", max: 172_800_000 }, { key: "old", label: "+2 d", max: Infinity }];
const nowIso = () => new Date().toISOString();
const normalized = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

/** Pending work under the operator's own session and RLS. No action executes from this list. */
export default async function OperatorInboxPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, user, membership } = await requireOperator();
  const params = await searchParams;
  const group = typeof params.tipo === "string" && Object.hasOwn(GROUPS, params.tipo) ? params.tipo : "";
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 160) : "";
  const newest = params.ordem === "recentes";
  const storeFilter = typeof params.loja === "string" && /^[0-9a-f-]{36}$/.test(params.loja) ? params.loja : "";
  const atStore = params.naloja === "1";
  const showSnoozed = params.adiados === "1";
  const canCommercial = operatorCan(membership.operator_role ?? "admin", "admin");
  const today = new Intl.DateTimeFormat("en-CA", {timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const canCredit = operatorCan(membership.operator_role ?? "admin", "credit");
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const results = await Promise.all([
    client.from("support_tickets").select("id, store_id, subject, last_message_at, created_at, assignee_id").eq("status", "open").order("last_message_at", { ascending: true }).limit(100),
    client.from("customer_requests").select("id, customer_name, kind, message, created_at, assignee_id").eq("status", "open").order("created_at").limit(100),
    client.rpc("operator_inbox_messages").limit(100),
    client.from("sale_cancellation_requests").select("id, store_id, kind, reason, created_at").eq("status", "pending").order("created_at").limit(100),
    client.from("operator_tasks").select("id, title, due_at, application_id").or(`assignee_id.eq.${user.id},and(assignee_id.is.null,created_by.eq.${user.id})`).is("done_at", null).lte("due_at", nowIso()).order("due_at").limit(100),
    client.from("applications").select("id, protocol, store_id, submitted_at, customer_waiting").eq("status", "submitted").order("submitted_at").limit(100),
    client.from("store_payouts").select("id, store_id, amount_cents, created_at").eq("status", "failed").order("created_at").limit(100),
    client.from("lgpd_requests").select("id, kind, created_at, due_on").eq("status", "open").order("created_at").limit(100),
    client.rpc("operator_reconciliation", { p_kind: null, p_limit: 100 }),
    canCommercial ? client.from("operator_prospects").select("id, name, stage, next_contact_on", {count:"exact"}).not("stage", "in", "(closed,lost)").lte("next_contact_on", today).order("next_contact_on").order("id").limit(100) : Promise.resolve({data:[],error:null,count:0}),
    client.from("store_payouts").select("id, store_id, amount_cents, created_at").eq("source", "advance").eq("status", "awaiting_approval").order("created_at").limit(100),
  ]);
  const [{ data: tickets }, { data: requests }, { data: messages }, { data: cancellations }, { data: tasks }, { data: waiting }, { data: failedPayouts }, { data: lgpd }, { data: reconciliation }, { data: prospects }, { data: advances }] = results;
  const sourceLabels = ["suporte das lojas", "pedidos dos clientes", "mensagens", "cancelamentos", "lembretes", "análises", "antecipações com falha", "LGPD", "conciliação", "retornos comerciais", "antecipações a aprovar"];
  const failedSources = results.flatMap((result, index) => result.error ? [sourceLabels[index]] : []);
  const limited = results.some(result => Array.isArray(result.data) && result.data.length >= 100);
  // Page of each source, same order as sourceLabels (messages have no list of their own).
  const sourceHrefs = ["/operador/suporte", "/operador/atendimentos", "", "/operador/cancelamentos", "/operador/pendencias", "/operador/fila", "/operador/repasses", "/operador/lgpd", "/operador/conciliacao", "/operador/prospeccao", "/operador/repasses"];
  const cutSources = results.flatMap((result, index) => Array.isArray(result.data) && result.data.length >= 100 && sourceHrefs[index] ? [index] : []);
  const todayStart = new Date(`${today}T00:00:00-03:00`).toISOString();
  const mine = `assignee_id.eq.${user.id},and(assignee_id.is.null,created_by.eq.${user.id})`;
  // Side cards: my tasks done today against the open ones, job health and stores blocking advances.
  const [{ count: doneToday }, { count: openTasks }, { data: beats }, { count: storesWithoutAccount }, { data: snoozeRows }, { data: routineRows }] = await Promise.all([
    client.from("operator_tasks").select("id", { count: "exact", head: true }).or(mine).gte("done_at", todayStart),
    client.from("operator_tasks").select("id", { count: "exact", head: true }).or(mine).is("done_at", null),
    client.from("system_heartbeats").select("job, last_run_at, last_ok_at, last_error, details"),
    client.from("stores").select("id", { count: "exact", head: true }).eq("active", true).is("payout_method", null),
    client.from("operator_inbox_snoozes").select("item_key, until").eq("user_id", user.id).gt("until", nowIso()),
    client.from("operator_routine_checks").select("item").eq("user_id", user.id).eq("day", today),
  ]);
  const snoozed = new Map(((snoozeRows ?? []) as { item_key: string; until: string }[]).map((row) => [row.item_key, row.until]));
  const routineDone = new Set(((routineRows ?? []) as { item: string }[]).map((row) => row.item));
  const { data: stores, error: storesError } = await selectByIds<{ id: string; name: string; payout_method: string | null }>(client, "stores", "id, name, payout_method", [...(tickets ?? []).map(row => row.store_id), ...(cancellations ?? []).map(row => row.store_id), ...(waiting ?? []).map(row => row.store_id), ...(failedPayouts ?? []).map(row => row.store_id), ...(advances ?? []).map(row => row.store_id)]);
  if (storesError) failedSources.push("nomes das lojas");
  const ownerIds = [...(tickets ?? []), ...(requests ?? [])].flatMap(row => row.assignee_id ? [row.assignee_id] : []);
  const { data: owners } = await selectByIds<{ user_id: string; display_name: string | null }>(client, "user_memberships", "user_id, display_name", ownerIds, "user_id");
  const ownerById = new Map(owners.map(row => [row.user_id, row.display_name]));
  const ownerName = (id: string | null) => id === user.id ? "Você" : id ? ownerById.get(id) ?? "Operador da equipe" : "Sem responsável";
  const storeName = new Map(stores.map(row => [row.id, row.name]));
  const storeWithoutAccount = new Set(stores.filter(row => !row.payout_method).map(row => row.id));
  const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
  const all: Item[] = [
    ...(prospects ?? []).map(row => ({key:`prospect-${row.id}`,group:"comercial",kind:row.next_contact_on===today?"Retorno comercial hoje":"Retorno comercial vencido",icon:<AlarmClock size={20} aria-hidden="true"/>,title:row.name,detail:"Acompanhe o contato comercial na prospecção.",at:`${row.next_contact_on}T12:00:00-03:00`,href:`/operador/prospeccao?editar=${row.id}`,action:"Abrir contato",deadline:row.next_contact_on ? formatDay(row.next_contact_on) : undefined})),
    ...(waiting ?? []).map(row => ({ key: `a-${row.id}`, group: "analise", kind: row.customer_waiting ? "Cliente aguardando na loja" : "Análise de crédito", icon: <FileText size={20} aria-hidden="true" />, title: `${storeName.get(row.store_id) ?? "Loja"} · ${row.protocol}`, detail: "Aguardando a primeira análise", at: row.submitted_at, storeId: row.store_id, applicationId: row.id, href: `/operador/solicitacoes/${row.id}`, action: canCredit ? "Analisar solicitação" : "Ver solicitação" })),
    ...(failedPayouts ?? []).map(row => ({ key: `p-${row.id}`, group: "dinheiro", kind: "Antecipação com falha", icon: <Banknote size={20} aria-hidden="true" />, storeId: row.store_id, title: storeName.get(row.store_id) ?? "Loja", detail: `${money(Number(row.amount_cents))} não foi enviado. Confira a conta de recebimento e a situação da antecipação.`, at: row.created_at, href: "/operador/repasses", action: canFinance ? "Conferir antecipações" : "Ver antecipações" })),
    ...(advances ?? []).map(row => ({ key: `ad-${row.id}`, group: "dinheiro", kind: "Antecipação a aprovar", icon: <Banknote size={20} aria-hidden="true" />, storeId: row.store_id, title: storeName.get(row.store_id) ?? "Loja", ...(storeWithoutAccount.has(row.store_id)
      ? { detail: `${money(Number(row.amount_cents))} travado: a loja não tem conta de recebimento.`, href: `/operador/lojas/${row.store_id}?aba=config#conta`, action: "Cadastrar conta" }
      : { detail: `${money(Number(row.amount_cents))} esperando aprovação. A loja recebe em até 24 horas.`, href: "/operador/repasses", action: canFinance ? "Aprovar antecipação" : "Ver antecipações" }), at: row.created_at })),
    ...((reconciliation ?? []) as ReconciliationRow[]).filter(row => row.kind !== "payout_stuck").map(row => ({ key: `x-${row.kind}-${row.ref}`, group: "dinheiro", kind: "Conciliação", icon: <Scale size={20} aria-hidden="true" />, title: `${RECONCILIATION_KINDS[row.kind]?.label ?? row.kind}${row.amount_cents ? ` · ${money(Number(row.amount_cents))}` : ""}`, detail: row.store_name ?? "Loja não identificada", at: row.happened_at ?? nowIso(), href: `/operador/conciliacao?tipo=${row.kind}`, action: canFinance ? "Conferir valores" : "Ver conciliação" })),
    ...(lgpd ?? []).map(row => ({ key: `l-${row.id}`, group: "clientes", kind: "Pedido LGPD", icon: <ShieldAlert size={20} aria-hidden="true" />, title: `Pedido de ${row.kind}`, detail: "Consulte o pedido do titular e acompanhe o atendimento.", at: row.created_at, href: "/operador/lgpd", action: "Ver pedidos LGPD", deadline: row.due_on ? formatDay(row.due_on) : undefined })),
    ...(tickets ?? []).map(row => ({ key: `t-${row.id}`, group: "lojas", kind: "Suporte da loja", icon: <LifeBuoy size={20} aria-hidden="true" />, storeId: row.store_id, title: row.subject, detail: storeName.get(row.store_id) ?? "Loja", at: row.last_message_at ?? row.created_at, href: `/operador/suporte/${row.id}`, action: "Abrir chamado", owner: ownerName(row.assignee_id) })),
    ...(requests ?? []).map(row => ({ key: `r-${row.id}`, group: "clientes", kind: "Pedido do cliente", icon: <Headset size={20} aria-hidden="true" />, title: row.customer_name || "Pedido do cliente", detail: row.message ?? "", at: row.created_at, href: `/operador/atendimentos?pedido=${row.id}`, action: "Ver atendimentos", owner: ownerName(row.assignee_id) })),
    ...((messages ?? []) as { application_id: string; protocol: string; store_name: string; body: string; created_at: string }[]).map(row => ({ key: `m-${row.application_id}`, group: "lojas", kind: "Mensagem na solicitação", icon: <MessagesSquare size={20} aria-hidden="true" />, applicationId: row.application_id, title: `${row.store_name} · ${row.protocol}`, detail: row.body ?? "", at: row.created_at, href: `/operador/solicitacoes/${row.application_id}#conversa`, action: "Abrir conversa" })),
    ...(cancellations ?? []).map(row => ({ key: `c-${row.id}`, group: "lojas", kind: row.kind === "devolucao" ? "Devolução" : "Cancelamento", icon: <Undo2 size={20} aria-hidden="true" />, storeId: row.store_id, title: storeName.get(row.store_id) ?? "Loja", detail: row.reason, at: row.created_at, href: "/operador/cancelamentos", action: canFinance ? "Analisar pedidos" : "Ver pedidos" })),
    ...(tasks ?? []).map(row => ({ key: `k-${row.id}`, group: "meus", kind: "Lembrete", icon: <AlarmClock size={20} aria-hidden="true" />, title: row.title, applicationId: row.application_id ?? undefined, detail: row.application_id ? "Tarefa ligada a uma solicitação" : "Tarefa sob sua responsabilidade", at: row.due_at, href: `/operador/pendencias?filtro=overdue&q=${encodeURIComponent(row.title)}`, action: "Gerenciar tarefa", owner: "Você", deadline: formatDateTime(row.due_at) })),
  ];
  const loaded = all;
  const active = loaded.filter((item) => !snoozed.has(item.key));
  const pool = showSnoozed ? loaded.filter((item) => snoozed.has(item.key)) : active;
  const query = normalized(search);
  const filtered = pool.filter(item => (!group || item.group === group) && (!storeFilter || item.storeId === storeFilter) && (!atStore || item.kind === "Cliente aguardando na loja") && (!query || normalized(`${item.kind} ${item.title} ${item.detail}`).includes(query)))
    .sort((a, b) => newest ? Date.parse(b.at) - Date.parse(a.at) : Date.parse(a.at) - Date.parse(b.at));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(pages, typeof params.pagina === "string" && /^\d{1,5}$/.test(params.pagina) ? Math.max(1, Number(params.pagina)) : 1);
  const items = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const href = (targetGroup: string, targetPage = 1) => {
    const next = new URLSearchParams();
    if (targetGroup) next.set("tipo", targetGroup);
    if (search) next.set("q", search);
    if (newest) next.set("ordem", "recentes");
    if (storeFilter) next.set("loja", storeFilter);
    if (atStore) next.set("naloja", "1");
    if (showSnoozed) next.set("adiados", "1");
    if (targetPage > 1) next.set("pagina", String(targetPage));
    return `/operador/caixa${next.size ? `?${next}` : ""}`;
  };
  const newestHref = (recent: boolean) => {
    const next = new URLSearchParams();
    if (group) next.set("tipo", group);
    if (search) next.set("q", search);
    if (recent) next.set("ordem", "recentes");
    if (storeFilter) next.set("loja", storeFilter);
    if (atStore) next.set("naloja", "1");
    if (showSnoozed) next.set("adiados", "1");
    return `/operador/caixa${next.size ? `?${next}` : ""}`;
  };
  const withParam = (key: string, value: string) => {
    const next = new URL(href(group), "http://x").searchParams;
    if (value) next.set(key, value); else next.delete(key);
    return `/operador/caixa${next.size ? `?${next}` : ""}`;
  };
  const activeFilters = Boolean(group || search || newest || storeFilter || atStore || showSnoozed);
  const backHref = href(group, page);
  const now = Date.parse(nowIso());
  const waited = (item: Item) => now - Date.parse(item.at);
  const ages = AGES.map((age, index) => ({ ...age, value: active.filter((item) => waited(item) < age.max && (index === 0 || waited(item) >= AGES[index - 1].max)).length }));
  const moneyWaiting = [...(advances ?? []), ...(failedPayouts ?? [])].reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const inStore = (waiting ?? []).filter((row) => row.customer_waiting).length;
  const old = active.filter((item) => waited(item) >= 172_800_000).length;
  const sections = [
    { key: "old", title: "Esperando há mais de 2 dias", hint: "Comece por aqui", items: items.filter((item) => waited(item) >= 172_800_000) },
    { key: "mid", title: "Entre 1 e 2 dias", hint: "Ainda dentro do prazo", items: items.filter((item) => waited(item) >= 86_400_000 && waited(item) < 172_800_000) },
    { key: "new", title: "Últimas 24 horas", hint: "Chegaram há pouco", items: items.filter((item) => waited(item) < 86_400_000) },
  ];
  const waitTone = (item: Item) => waited(item) >= 172_800_000 ? "is-old" : waited(item) >= 86_400_000 ? "is-mid" : "is-new";
  const next = [...active].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
  const groupCounts = Object.entries(GROUPS).map(([key, label]) => ({ key, label, count: active.filter((item) => item.group === key).length }));
  const maxAge = Math.max(1, ...ages.map((age) => age.value));
  const done = doneToday ?? 0;
  const doneTotal = done + (openTasks ?? 0);
  const doneShare = doneTotal ? Math.round(done / doneTotal * 100) : 0;
  const jobProblems = heartbeatProblems((beats ?? []) as Heartbeat[], now, aiReviewConfigured() ? new Set(["analise_ia"]) : undefined);
  const routineCounts: Record<string, number | null> = { fila: (waiting ?? []).length, antecipacoes: (advances ?? []).length + (failedPayouts ?? []).length, conciliacao: ((reconciliation ?? []) as ReconciliationRow[]).length, cobranca: null };
  const routineLeft = ROUTINE.filter((row) => !routineDone.has(row.item)).length;
  const storeOptions = [...new Map(loaded.filter((item) => item.storeId).map((item) => [item.storeId!, storeName.get(item.storeId!) ?? "Loja"])).entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const flash = Object.keys(FLASH).find((key) => params[key as keyof Params] === "1");
  const arrivals = active.map((item) => Date.parse(item.at)).filter(Number.isFinite);
  return <div className="page-content ob-page inbox-bento">
    <header className="ob-hello">
      <div><p>{new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(new Date(now))} · tudo o que precisa de uma pessoa</p><h1>Caixa de entrada</h1></div>
      <div className="ob-acts">
        <InboxLive newest={arrivals.length ? Math.max(...arrivals) : 0} arrivals={arrivals} />
        <SearchForm to="/operador/consultas" className="ob-search" role="search" aria-label="Consultar CPF ou CNPJ"><Search size={16} aria-hidden="true" /><label htmlFor="quick-document" className="screen-reader-only">CPF ou CNPJ</label><input id="quick-document" name="documento" required inputMode="text" autoComplete="off" placeholder="Consultar CPF ou CNPJ" maxLength={18} /><button className="ob-chip" type="submit">Consultar</button></SearchForm>
        <Link className="ob-btn is-dark" href={next?.href ?? "/operador/fila"} prefetch={false}><span className="ob-btn-icon"><Play size={14} aria-hidden="true" /></span>{next ? "Começar pelo mais antigo" : "Abrir fila de análise"}</Link>
      </div>
    </header>
    {flash && <p className="info-banner" role="status">{FLASH[flash]}</p>}
    {params.erro && ERRORS[params.erro] && <p className="form-error" role="alert">{ERRORS[params.erro]}</p>}
    {failedSources.length > 0 && <ErrorNote retry>Não foi possível carregar: {failedSources.join(", ")}. Os itens e contadores abaixo podem estar incompletos.</ErrorNote>}
    {limited && <div className="info-banner inbox-limit" role="status"><span>Esta caixa carrega até 100 registros por fonte. A busca e os contadores usam esse recorte; consulte as áreas para ver a lista completa.</span>{cutSources.map(index => <Link key={index} className="ob-chip" href={sourceHrefs[index]}>Abrir {sourceLabels[index]}</Link>)}</div>}

    <div className="ob-grid inbox-grid">
      <section className="ob-card ob-dark inbox-focus" aria-labelledby="inbox-next">
        <div className="ob-head"><h2 id="inbox-next" className="ob-label">Próximo item</h2>{inStore > 0 && <span className="ob-chip is-on">{inStore} cliente(s) na loja</span>}</div>
        {next ? <>
          <div><small>{next.kind} · {GROUPS[next.group]} · {waitLabel(next.at)}{next.owner ? ` · Responsável: ${next.owner}` : ""}{next.deadline ? ` · Prazo: ${next.deadline}` : ""}</small><p className="ob-dark-title">{next.title}</p>{next.detail && <p>{next.detail.length > 140 ? `${next.detail.slice(0, 140)}…` : next.detail}</p>}</div>
          <Link className="ob-white-btn" href={next.href} prefetch={false}>{next.action} <ArrowRight size={16} aria-hidden="true" /></Link>
          <form action={snoozeInboxItem}><input type="hidden" name="item_key" value={next.key} /><input type="hidden" name="until" value="1h" /><input type="hidden" name="back" value={backHref} /><button type="submit" className="ob-chip inbox-skip">Pular por 1 hora e ver o próximo</button></form>
        </> : <>
          <div><small>Nada esperando agora</small><p className="ob-dark-title">Caixa zerada</p><p>Quando chegar uma análise, antecipação, pedido de cliente ou chamado de loja, o mais antigo aparece aqui com o botão para resolver.</p></div>
          <Link className="ob-white-btn" href="/operador/fila">Abrir fila de análise <ArrowRight size={16} aria-hidden="true" /></Link>
        </>}
        <details className="inbox-routine-details"><summary>Rotina do dia · {routineLeft ? `${routineLeft} de ${ROUTINE.length} por fazer` : "Concluída"}</summary>
        <ul className="ob-list inbox-routine">{ROUTINE.map((row) => { const doneItem = routineDone.has(row.item); return <li key={row.item} className={doneItem ? "is-done" : undefined}><div>
          <form action={toggleRoutine}><input type="hidden" name="item" value={row.item} /><input type="hidden" name="back" value={backHref} /><button type="submit" className="inbox-check" aria-pressed={doneItem} aria-label={`${doneItem ? "Desmarcar" : "Marcar como feito"}: ${row.label}`}>{doneItem && <CheckCircle2 size={16} aria-hidden="true" />}</button></form>
          <Link href={row.href} prefetch={false} className="ob-txt"><strong>{row.label}{routineCounts[row.item] ? ` · ${routineCounts[row.item]}` : ""}</strong><small>{row.hint}</small></Link>
        </div></li>; })}</ul>
        </details>
      </section>

      <section className="ob-card inbox-work" aria-labelledby="inbox-work-title">
        <div className="ob-head inbox-work-head"><div><h2 id="inbox-work-title">Lista de trabalho</h2><p>{group ? `${GROUPS[group]} · ` : ""}{filtered.length} item(ns) · {newest ? "mais recentes primeiro" : "mais antigos primeiro"}</p></div>
          <form method="get" className="ob-search inbox-search" role="search">
            {group && <input type="hidden" name="tipo" value={group} />}
            {newest && <input type="hidden" name="ordem" value="recentes" />}
            <Search size={16} aria-hidden="true" /><label htmlFor="inbox-search" className="screen-reader-only">Buscar nos itens carregados</label><input id="inbox-search" type="search" name="q" defaultValue={search} maxLength={160} autoComplete="off" placeholder="Cliente, loja, protocolo ou assunto" />
          </form>
          <form method="get" className="inbox-store-filter">
            {group && <input type="hidden" name="tipo" value={group} />}{search && <input type="hidden" name="q" value={search} />}{newest && <input type="hidden" name="ordem" value="recentes" />}{atStore && <input type="hidden" name="naloja" value="1" />}{showSnoozed && <input type="hidden" name="adiados" value="1" />}
            <label htmlFor="inbox-store" className="screen-reader-only">Filtrar por loja</label>
            <select id="inbox-store" name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{storeOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
            <button type="submit" className="ob-chip">Filtrar</button>
          </form>
          <div className="ob-chips"><Link className={`ob-chip${atStore ? " is-on" : ""}`} href={withParam("naloja", atStore ? "" : "1")}>Cliente na loja {inStore}</Link><Link className={`ob-chip${showSnoozed ? " is-on" : ""}`} href={showSnoozed ? "/operador/caixa" : "/operador/caixa?adiados=1"}>Adiados {snoozed.size}</Link><Link className={`ob-chip${!newest ? " is-on" : ""}`} href={newestHref(false)}>Mais antigos</Link><Link className={`ob-chip${newest ? " is-on" : ""}`} href={newestHref(true)}>Mais recentes</Link>{activeFilters && <Link className="ob-chip" href="/operador/caixa">Limpar filtros</Link>}</div>
        </div>
        <nav className="ob-chips inbox-areas" aria-label="Filtrar por área"><Link className={`ob-chip${!group ? " is-on" : ""}`} href={href("")} aria-current={!group ? "page" : undefined}>Todas</Link>{groupCounts.map(row => <Link key={row.key} className={`ob-chip${group === row.key ? " is-on" : ""}`} href={href(row.key)} aria-current={group === row.key ? "page" : undefined}>{row.label} · {row.count}</Link>)}</nav>
        <div className="ob-cols">{sections.map((section) => <section key={section.key} className={`ob-col inbox-col is-${section.key}`} aria-labelledby={`inbox-${section.key}`}>
          <header><h3 id={`inbox-${section.key}`}>{section.title}</h3><span>{section.items.length}</span></header>
          {section.items.length === 0 ? <p className="ob-ghost">{activeFilters ? "Nada com estes filtros." : EMPTY_COLUMN[section.key]}</p>
            : <ul className="ob-list inbox-items">{section.items.map(item => <li key={item.key} className="inbox-item"><Link href={item.href} prefetch={false} aria-label={`${item.action}: ${item.title}`} className={`inbox-row ${waitTone(item)}`}>
              <span className="ob-ico">{item.icon}</span>
              <span className="ob-txt"><small>{item.kind} · {GROUPS[item.group]}</small><strong>{item.title}</strong>{item.owner && <small>Responsável: {item.owner}</small>}{item.deadline && <small>Prazo: {item.deadline}</small>}{item.detail && <small>{item.detail}</small>}<small className="inbox-wait" title={formatDateTime(item.at)}><Clock3 size={12} aria-hidden="true" /> <time dateTime={item.at}>{waitLabel(item.at)}</time> · {item.action}</small></span>
            </Link>
              <div className="inbox-item-actions">
                {/^(a|r|t)-/.test(item.key) && !showSnoozed && <form action={takeInboxItem}><input type="hidden" name="item_key" value={item.key} /><input type="hidden" name="back" value={backHref} /><button type="submit" className="ob-chip">Pegar para mim</button></form>}
                {showSnoozed
                  ? <form action={wakeInboxItem}><input type="hidden" name="item_key" value={item.key} /><input type="hidden" name="back" value={backHref} /><button type="submit" className="ob-chip">Trazer de volta{snoozed.get(item.key) ? ` (até ${formatDateTime(snoozed.get(item.key)!)})` : ""}</button></form>
                  : <details className="inbox-menu"><summary className="ob-chip">Adiar</summary><div>{(["1h", "tarde", "amanha", "segunda"] as const).map((option) => <form key={option} action={snoozeInboxItem}><input type="hidden" name="item_key" value={item.key} /><input type="hidden" name="until" value={option} /><input type="hidden" name="back" value={backHref} /><button type="submit">{QUICK_TIMES[option]}</button></form>)}</div></details>}
                <details className="inbox-menu"><summary className="ob-chip">Lembrar depois</summary><div>{(["1h", "amanha", "segunda"] as const).map((option) => <form key={option} action={remindInboxItem}><input type="hidden" name="title" value={item.title} /><input type="hidden" name="until" value={option} />{item.applicationId && <input type="hidden" name="application_id" value={item.applicationId} />}<input type="hidden" name="back" value={backHref} /><button type="submit">{QUICK_TIMES[option]}</button></form>)}</div></details>
              </div>
            </li>)}</ul>}
        </section>)}</div>
        <ListPagination page={page} count={filtered.length} pageSize={PAGE_SIZE} href={(n) => href(group, n)} label="Páginas da caixa de entrada" />
      </section>

      <Link href={href("")} className="ob-card inbox-k1"><div className="ob-head"><span className="ob-label">Itens abertos</span><span className="ob-arrow"><ArrowRight size={14} aria-hidden="true" /></span></div>
        <div className="ob-kpi"><div><span className="ob-big">{active.length}</span><small>{groupCounts.filter((row) => row.count).length} de {groupCounts.length} áreas com itens</small></div><Ticks value={active.length} /></div></Link>
      <article className="ob-card inbox-k2"><div className="ob-head"><span className="ob-label">Esperando há mais de 2 dias</span>{old > 0 && <span className="ob-dot" aria-hidden="true" />}</div>
        <div className="ob-kpi"><div><span className="ob-big">{old}</span><small>{old ? "comece por eles" : "meta: nenhum item antigo"}</small></div><Ticks value={old} /></div></article>
      <Link href="/operador/repasses" className="ob-card inbox-k3"><div className="ob-head"><span className="ob-label">Dinheiro parado</span><span className="ob-arrow"><ArrowRight size={14} aria-hidden="true" /></span></div>
        <div className="ob-kpi"><div><span className="ob-big">{money(moneyWaiting)}</span><small>{(advances ?? []).length} antecipação(ões) a aprovar · {(failedPayouts ?? []).length} com falha</small></div></div></Link>

      <section className="ob-card inbox-done" aria-labelledby="inbox-done-title">
        <div className="ob-head"><h2 id="inbox-done-title">Concluídos hoje</h2><Link className="ob-arrow" href="/operador/pendencias" aria-label="Abrir fila de pendências"><ArrowRight size={14} aria-hidden="true" /></Link></div>
        <div className="ob-ring" style={{ ["--v" as string]: doneShare }} role="img" aria-label={`${done} tarefa(s) concluída(s) hoje de ${doneTotal}`}><span>{done}<small>de {doneTotal}</small></span></div>
        <p className="ob-quiet">Suas tarefas e lembretes concluídos hoje, contra os que ainda estão abertos.</p>
        <p className="ob-quiet inbox-keys">Teclado: <kbd>J</kbd>/<kbd>K</kbd> navegar · <kbd>Enter</kbd> abrir · <kbd>/</kbd> buscar</p>
      </section>

      <details className="ob-card inbox-age">
        <summary>Idade dos itens</summary>
        <ul className="ob-hist" aria-label="Itens por tempo de espera">{ages.map((age) => <li key={age.key} className={age.key === "old" && age.value ? "is-on" : undefined} aria-label={`${age.label}: ${age.value}`}><b>{age.value}</b><i style={{ height: `${Math.max(6, age.value / maxAge * 70)}px` }} />{age.label}</li>)}</ul>
        <p className="ob-quiet">Itens com mais de 2 dias geram aviso por e-mail.</p>
      </details>

      <section className="ob-card inbox-system" aria-labelledby="inbox-system-title">
        <div className="ob-head"><h2 id="inbox-system-title">Agora no sistema</h2><Link className="ob-arrow" href="/operador/saude" aria-label="Abrir saúde do sistema"><ArrowRight size={14} aria-hidden="true" /></Link></div>
        <ul className="ob-list">
          <li><Link href="/operador/saude" prefetch={false}><span className="ob-ico">{jobProblems.length ? "!" : <CheckCircle2 size={16} aria-hidden="true" />}</span><span className="ob-txt"><strong>{jobProblems.length ? `${jobProblems.length} rotina(s) com problema` : "Rotinas automáticas em dia"}</strong><small>{jobProblems.length ? jobProblems.slice(0, 2).map((row) => `${row.label}: ${row.problem}`).join(" · ") : "lembretes, backup e verificações"}</small></span></Link></li>
          <li><Link href="/operador/lojas?filtro=incompleto" prefetch={false}><span className="ob-ico">{storesWithoutAccount ? "!" : <CheckCircle2 size={16} aria-hidden="true" />}</span><span className="ob-txt"><strong>{storesWithoutAccount ? `${storesWithoutAccount} loja(s) sem conta de recebimento` : "Todas as lojas com conta de recebimento"}</strong><small>{storesWithoutAccount ? "antecipações travadas até o cadastro" : "antecipações podem ser enviadas"}</small></span></Link></li>
        </ul>
      </section>

      <section className="ob-card inbox-shortcuts" aria-labelledby="inbox-shortcuts-title">
        <div className="ob-head"><h2 id="inbox-shortcuts-title">Atalhos</h2></div>
        <div className="ob-chips">
          <Link className="ob-chip" href="/operador/pendencias#nova-tarefa">+ Nova tarefa</Link>
          <Link className="ob-chip" href="/operador/tarefas">+ Lembrete</Link>
          <Link className="ob-chip" href="/operador/fila">Fila de análise</Link>
          <Link className="ob-chip" href="/operador/cobranca-hoje">Cobrança de hoje</Link>
          <Link className="ob-chip" href="/operador/atendimentos">Atendimento ao cliente</Link>
          <Link className="ob-chip" href="/operador/suporte">Suporte às lojas</Link>
        </div>
      </section>

    </div>
  </div>;
}

const EMPTY_COLUMN: Record<string, string> = { old: "Nada atrasado.", mid: "Nada no limite do prazo.", new: "O que chegar hoje aparece aqui." };

/** Twelve ticks, one filled per item up to twelve. */
function Ticks({ value }: { value: number }) {
  return <span className="ob-ticks" aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <i key={index} className={index < value ? "is-on" : undefined} />)}</span>;
}
