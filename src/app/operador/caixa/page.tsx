import type { ReactNode } from "react";
import Link from "next/link";
import { AlarmClock, ArrowRight, Banknote, Clock3, FileText, Headset, Inbox, LifeBuoy, MessagesSquare, Scale, Search, ShieldAlert, Undo2 } from "lucide-react";
import { SegmentBar } from "@/components/charts";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { RECONCILIATION_KINDS, type ReconciliationRow } from "@/lib/operator/reconciliation";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime, waitLabel } from "@/lib/ui/labels";
import "./inbox.css";

type Item = { key: string; group: string; kind: string; icon: ReactNode; title: string; detail: string; at: string; href: string; action: string };
type Params = { tipo?: string; q?: string; ordem?: string; pagina?: string };
const GROUPS: Record<string, string> = { analise: "Análise", lojas: "Lojas", clientes: "Clientes", dinheiro: "Financeiro", comercial: "Comercial", meus: "Meus lembretes" };
const PAGE_SIZE = 30;
const GROUP_COLORS: Record<string, string> = { analise: "var(--chart-1)", lojas: "var(--chart-2)", clientes: "var(--chart-3)", dinheiro: "var(--chart-4)", comercial: "var(--chart-5)", meus: "var(--muted)" };
const AGES = [{ key: "1h", label: "até 1 h", max: 3_600_000 }, { key: "6h", label: "1 a 6 h", max: 21_600_000 }, { key: "24h", label: "6 a 24 h", max: 86_400_000 }, { key: "2d", label: "1 a 2 dias", max: 172_800_000 }, { key: "old", label: "mais de 2 dias", max: Infinity }];
const nowIso = () => new Date().toISOString();
const normalized = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

/** Pending work under the operator's own session and RLS. No action executes from this list. */
export default async function OperatorInboxPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, user, membership } = await requireOperator();
  const params = await searchParams;
  const group = typeof params.tipo === "string" && Object.hasOwn(GROUPS, params.tipo) ? params.tipo : "";
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 160) : "";
  const newest = params.ordem === "recentes";
  const canCommercial = operatorCan(membership.operator_role ?? "admin", "admin");
  const today = new Intl.DateTimeFormat("en-CA", {timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const canCredit = operatorCan(membership.operator_role ?? "admin", "credit");
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const results = await Promise.all([
    client.from("support_tickets").select("id, store_id, subject, last_message_at, created_at").eq("status", "open").order("last_message_at", { ascending: true }).limit(100),
    client.from("customer_requests").select("id, customer_name, kind, message, created_at").eq("status", "open").order("created_at").limit(100),
    client.rpc("operator_inbox_messages").limit(100),
    client.from("sale_cancellation_requests").select("id, store_id, kind, reason, created_at").eq("status", "pending").order("created_at").limit(100),
    client.from("operator_tasks").select("id, title, due_at, application_id").or(`assignee_id.eq.${user.id},and(assignee_id.is.null,created_by.eq.${user.id})`).is("done_at", null).lte("due_at", nowIso()).order("due_at").limit(100),
    client.from("applications").select("id, protocol, store_id, submitted_at, customer_waiting").eq("status", "submitted").order("submitted_at").limit(100),
    client.from("store_payouts").select("id, store_id, amount_cents, created_at").eq("status", "failed").order("created_at").limit(100),
    client.from("lgpd_requests").select("id, kind, created_at").eq("status", "open").order("created_at").limit(100),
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
  const { data: stores, error: storesError } = await selectByIds<{ id: string; name: string; payout_method: string | null }>(client, "stores", "id, name, payout_method", [...(tickets ?? []).map(row => row.store_id), ...(cancellations ?? []).map(row => row.store_id), ...(waiting ?? []).map(row => row.store_id), ...(failedPayouts ?? []).map(row => row.store_id), ...(advances ?? []).map(row => row.store_id)]);
  if (storesError) failedSources.push("nomes das lojas");
  const storeName = new Map(stores.map(row => [row.id, row.name]));
  const storeWithoutAccount = new Set(stores.filter(row => !row.payout_method).map(row => row.id));
  const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
  const all: Item[] = [
    ...(prospects ?? []).map(row => ({key:`prospect-${row.id}`,group:"comercial",kind:row.next_contact_on===today?"Retorno comercial hoje":"Retorno comercial vencido",icon:<AlarmClock size={20} aria-hidden="true"/>,title:row.name,detail:"Acompanhe o contato comercial na prospecção.",at:`${row.next_contact_on}T12:00:00-03:00`,href:`/operador/prospeccao?editar=${row.id}`,action:"Abrir contato"})),
    ...(waiting ?? []).map(row => ({ key: `a-${row.id}`, group: "analise", kind: row.customer_waiting ? "Cliente aguardando na loja" : "Análise de crédito", icon: <FileText size={20} aria-hidden="true" />, title: `${storeName.get(row.store_id) ?? "Loja"} · ${row.protocol}`, detail: "Aguardando a primeira análise", at: row.submitted_at, href: `/operador/solicitacoes/${row.id}`, action: canCredit ? "Analisar solicitação" : "Ver solicitação" })),
    ...(failedPayouts ?? []).map(row => ({ key: `p-${row.id}`, group: "dinheiro", kind: "Antecipação com falha", icon: <Banknote size={20} aria-hidden="true" />, title: storeName.get(row.store_id) ?? "Loja", detail: `${money(Number(row.amount_cents))} não foi enviado. Confira a conta de recebimento e a situação da antecipação.`, at: row.created_at, href: "/operador/repasses", action: canFinance ? "Conferir antecipações" : "Ver antecipações" })),
    ...(advances ?? []).map(row => ({ key: `ad-${row.id}`, group: "dinheiro", kind: "Antecipação a aprovar", icon: <Banknote size={20} aria-hidden="true" />, title: storeName.get(row.store_id) ?? "Loja", ...(storeWithoutAccount.has(row.store_id)
      ? { detail: `${money(Number(row.amount_cents))} travado: a loja não tem conta de recebimento.`, href: `/operador/lojas/${row.store_id}?aba=config#conta`, action: "Cadastrar conta" }
      : { detail: `${money(Number(row.amount_cents))} esperando aprovação. A loja recebe em até 24 horas.`, href: "/operador/repasses", action: canFinance ? "Aprovar antecipação" : "Ver antecipações" }), at: row.created_at })),
    ...((reconciliation ?? []) as ReconciliationRow[]).filter(row => row.kind !== "payout_stuck").map(row => ({ key: `x-${row.kind}-${row.ref}`, group: "dinheiro", kind: "Conciliação", icon: <Scale size={20} aria-hidden="true" />, title: `${RECONCILIATION_KINDS[row.kind]?.label ?? row.kind}${row.amount_cents ? ` · ${money(Number(row.amount_cents))}` : ""}`, detail: row.store_name ?? "Loja não identificada", at: row.happened_at ?? nowIso(), href: `/operador/conciliacao?tipo=${row.kind}`, action: canFinance ? "Conferir valores" : "Ver conciliação" })),
    ...(lgpd ?? []).map(row => ({ key: `l-${row.id}`, group: "clientes", kind: "Pedido LGPD", icon: <ShieldAlert size={20} aria-hidden="true" />, title: `Pedido de ${row.kind}`, detail: "Consulte o pedido do titular e acompanhe o atendimento.", at: row.created_at, href: "/operador/lgpd", action: "Ver pedidos LGPD" })),
    ...(tickets ?? []).map(row => ({ key: `t-${row.id}`, group: "lojas", kind: "Suporte da loja", icon: <LifeBuoy size={20} aria-hidden="true" />, title: row.subject, detail: storeName.get(row.store_id) ?? "Loja", at: row.last_message_at ?? row.created_at, href: `/operador/suporte/${row.id}`, action: "Abrir chamado" })),
    ...(requests ?? []).map(row => ({ key: `r-${row.id}`, group: "clientes", kind: "Pedido do cliente", icon: <Headset size={20} aria-hidden="true" />, title: row.customer_name || "Pedido do cliente", detail: row.message ?? "", at: row.created_at, href: `/operador/atendimentos?pedido=${row.id}`, action: "Ver atendimentos" })),
    ...((messages ?? []) as { application_id: string; protocol: string; store_name: string; body: string; created_at: string }[]).map(row => ({ key: `m-${row.application_id}`, group: "lojas", kind: "Mensagem na solicitação", icon: <MessagesSquare size={20} aria-hidden="true" />, title: `${row.store_name} · ${row.protocol}`, detail: row.body ?? "", at: row.created_at, href: `/operador/solicitacoes/${row.application_id}#conversa`, action: "Abrir conversa" })),
    ...(cancellations ?? []).map(row => ({ key: `c-${row.id}`, group: "lojas", kind: row.kind === "devolucao" ? "Devolução" : "Cancelamento", icon: <Undo2 size={20} aria-hidden="true" />, title: storeName.get(row.store_id) ?? "Loja", detail: row.reason, at: row.created_at, href: "/operador/cancelamentos", action: canFinance ? "Analisar pedidos" : "Ver pedidos" })),
    ...(tasks ?? []).map(row => ({ key: `k-${row.id}`, group: "meus", kind: "Lembrete", icon: <AlarmClock size={20} aria-hidden="true" />, title: row.title, detail: row.application_id ? "Tarefa ligada a uma solicitação" : "Tarefa sob sua responsabilidade", at: row.due_at, href: `/operador/pendencias?filtro=overdue&q=${encodeURIComponent(row.title)}`, action: "Gerenciar tarefa" })),
  ];
  const query = normalized(search);
  const filtered = all.filter(item => (!group || item.group === group) && (!query || normalized(`${item.kind} ${item.title} ${item.detail}`).includes(query)))
    .sort((a, b) => newest ? Date.parse(b.at) - Date.parse(a.at) : Date.parse(a.at) - Date.parse(b.at));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(pages, typeof params.pagina === "string" && /^\d{1,5}$/.test(params.pagina) ? Math.max(1, Number(params.pagina)) : 1);
  const items = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const href = (targetGroup: string, targetPage = 1) => {
    const next = new URLSearchParams();
    if (targetGroup) next.set("tipo", targetGroup);
    if (search) next.set("q", search);
    if (newest) next.set("ordem", "recentes");
    if (targetPage > 1) next.set("pagina", String(targetPage));
    return `/operador/caixa${next.size ? `?${next}` : ""}`;
  };
  const activeFilters = Boolean(group || search || newest);
  const now = Date.parse(nowIso());
  const waited = (item: Item) => now - Date.parse(item.at);
  const ages = AGES.map((age, index) => ({ ...age, value: all.filter((item) => waited(item) < age.max && (index === 0 || waited(item) >= AGES[index - 1].max)).length }));
  const moneyWaiting = [...(advances ?? []), ...(failedPayouts ?? [])].reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const inStore = (waiting ?? []).filter((row) => row.customer_waiting).length;
  const old = all.filter((item) => waited(item) >= 172_800_000).length;
  const sections = [
    { key: "old", title: "Esperando há mais de 2 dias", hint: "Comece por aqui", items: items.filter((item) => waited(item) >= 172_800_000) },
    { key: "mid", title: "Entre 1 e 2 dias", hint: "Ainda dentro do prazo", items: items.filter((item) => waited(item) >= 86_400_000 && waited(item) < 172_800_000) },
    { key: "new", title: "Últimas 24 horas", hint: "Chegaram há pouco", items: items.filter((item) => waited(item) < 86_400_000) },
  ];
  const waitTone = (item: Item) => waited(item) >= 172_800_000 ? "is-old" : waited(item) >= 86_400_000 ? "is-mid" : "is-new";
  return <div className="page-content inbox-page">
    <div className="page-heading"><div><p className="eyebrow">Hoje</p><h1>Caixa de entrada</h1>
      <p>{all.length === 0 ? "Nada esperando por você agora." : `${all.length} pendência(s)${old ? ` · ${old} há mais de 2 dias` : ""}${inStore ? ` · ${inStore} cliente(s) esperando na loja` : ""}${moneyWaiting ? ` · ${money(moneyWaiting)} em antecipações esperando` : ""}.`}</p></div>
      <form action="/operador/consultas#consultar" method="get" className="search-form" role="search" aria-label="Consultar CPF ou CNPJ"><label htmlFor="quick-document" className="screen-reader-only">CPF ou CNPJ</label><input id="quick-document" name="documento" required inputMode="text" autoComplete="off" placeholder="CPF ou CNPJ" maxLength={18} /><button className="button-secondary" type="submit">Consultar</button></form></div>
    {failedSources.length > 0 && <ErrorNote retry>Não foi possível carregar: {failedSources.join(", ")}. Os itens e contadores abaixo podem estar incompletos.</ErrorNote>}
    <div className="inbox-layout">
      <aside className="inbox-rail" aria-label="Áreas e resumo">
        <nav className="inbox-areas" aria-label="Filtrar por área">
          <Link href={href("")} aria-current={!group ? "page" : undefined}><span>Tudo</span><b>{all.length}</b></Link>
          {Object.entries(GROUPS).map(([key, label]) => { const count = all.filter((item) => item.group === key).length; return <Link key={key} href={href(key)} aria-current={group === key ? "page" : undefined} style={{ ["--g" as string]: GROUP_COLORS[key] }}><span>{label}</span><b>{count}</b><i style={{ width: `${all.length ? count / all.length * 100 : 0}%` }} /></Link>; })}
        </nav>
        <dl className="inbox-facts">
          <div><dt>Cliente esperando na loja</dt><dd className={inStore ? "is-hot" : undefined}>{inStore}</dd></div>
          <div><dt>Análises na fila</dt><dd>{(waiting ?? []).length}</dd></div>
          <div><dt>Antecipações a aprovar</dt><dd>{(advances ?? []).length}</dd></div>
          <div><dt>Dinheiro esperando</dt><dd>{money(moneyWaiting)}</dd></div>
        </dl>
        <section className="panel"><SegmentBar title="Há quanto tempo esperam" parts={ages.map((age, index) => ({ label: age.label, value: age.value, display: String(age.value), color: ["var(--chart-2)", "var(--chart-1)", "var(--chart-3)", "var(--chart-5)", "var(--chart-4)"][index] }))} /></section>
      </aside>
      <div className="inbox-main">
        <details className="inbox-search-disclosure" open={Boolean(search || newest)}>
          <summary className="button-secondary"><Search size={16} aria-hidden="true" /> Buscar e ordenar</summary>
          <form method="get" className="inbox-search" role="search">
            {group && <input type="hidden" name="tipo" value={group} />}
            <div className="form-field"><label htmlFor="inbox-search">Buscar nos itens carregados</label><input id="inbox-search" type="search" name="q" defaultValue={search} maxLength={160} autoComplete="off" placeholder="Cliente, loja, protocolo ou assunto" /></div>
            <div className="form-field"><label htmlFor="inbox-order">Ordenar por</label><select id="inbox-order" name="ordem" defaultValue={newest ? "recentes" : "antigos"}><option value="antigos">Mais antigos primeiro</option><option value="recentes">Mais recentes primeiro</option></select></div>
            <button type="submit" className="button-primary"><Search size={16} aria-hidden="true" /> Aplicar</button>
            {activeFilters && <Link className="button-secondary" href="/operador/caixa">Limpar filtros</Link>}
          </form>
        </details>
        {limited && <div className="info-banner inbox-limit" role="status"><span>Esta caixa carrega até 100 registros por fonte. A busca e os contadores usam esse recorte; consulte as áreas para ver a lista completa.</span>{cutSources.map(index => <Link key={index} className="button-secondary" href={sourceHrefs[index]}>Abrir {sourceLabels[index]}</Link>)}</div>}
        {items.length === 0 ? <div className="inbox-empty"><Inbox size={32} aria-hidden="true" />
          <h3>{failedSources.length ? "Sem itens disponíveis neste recorte" : activeFilters ? "Nenhum item com estes filtros" : limited ? "Nenhum item neste recorte" : "Tudo em dia por aqui"}</h3>
          <p>{failedSources.length ? "Existem fontes indisponíveis. Tente carregar novamente antes de considerar a caixa concluída." : activeFilters ? "Ajuste a busca ou volte para todas as áreas." : "Quando uma loja mandar ficha, um cliente pedir ajuda ou uma antecipação precisar de aprovação, aparece aqui."}</p>
          <div className="inline-actions"><Link className="button-secondary" href={activeFilters ? "/operador/caixa" : "/operador/fila"}>{activeFilters ? "Ver todas as áreas" : "Abrir fila de análise"}</Link>{!activeFilters && <Link className="button-secondary" href="/operador/cobranca-hoje">Cobrança de hoje</Link>}</div>
        </div> : sections.filter((section) => section.items.length).map((section) => <section key={section.key} className={`inbox-section is-${section.key}`} aria-labelledby={`inbox-${section.key}`}>
          <div className="inbox-section-head"><h2 id={`inbox-${section.key}`}>{section.title}</h2><span>{section.items.length} · {section.hint}</span></div>
          <ul className="inbox-items">{section.items.map(item => <li key={item.key} className="inbox-item" style={{ ["--g" as string]: GROUP_COLORS[item.group] }}>
            <span className="inbox-item-icon">{item.icon}</span>
            <div className="inbox-item-copy"><p className="inbox-item-kind">{item.kind} · {GROUPS[item.group]}</p><h3>{item.title}</h3>{item.detail && <p className="inbox-item-description">{item.detail}</p>}</div>
            <div className="inbox-item-footer"><span className={`inbox-wait ${waitTone(item)}`} title={formatDateTime(item.at)}><Clock3 size={13} aria-hidden="true" /><time dateTime={item.at}>{waitLabel(item.at)}</time></span>
              <Link href={item.href} prefetch={false} className="button-secondary" aria-label={`${item.action}: ${item.title}`}>{item.action}<ArrowRight size={16} aria-hidden="true" /></Link></div>
          </li>)}</ul>
        </section>)}
        <ListPagination page={page} count={filtered.length} pageSize={PAGE_SIZE} href={(n) => href(group, n)} label="Páginas da caixa de entrada" />
      </div>
    </div>
  </div>;
}
