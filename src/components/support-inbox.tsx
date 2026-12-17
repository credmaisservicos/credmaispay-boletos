import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/chronicle/page-header";
import { ArrowUpRight, Headphones, Plus, Search } from "lucide-react";
import { ErrorNote, FilterChips } from "@/components/ui";
import { deadlineStatus } from "@/lib/operator/service-rules.mjs";
import { ListPagination } from "@/components/list-pagination";
import { SupportTicketForm } from "@/components/support-forms";
import { formatDay, formatDateTime, waitLabel } from "@/lib/ui/labels";
import { storeListPage } from "@/lib/store/list-filters";
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, supportId, supportListQuery, supportPriority, supportProtocol } from "@/lib/support-form-state";

export type SupportArea = "operator" | "store";
type Ticket = {
  id: string; subject: string; status: string; category: keyof typeof SUPPORT_CATEGORIES;
  store_name: string | null; parent_name: string | null; store_city: string | null;
  protocol: string | null; last_message_at: string; requested_reply_at: string | null;
  assignee_id: string | null; priority: string; unread: boolean; paused: boolean; paused_until: string | null;
  response_due_at?: string | null;
};
type Inbox = { items: Ticket[]; count: number; counts: Record<string, number> };
type Store = { id: string; name: string; city: string | null; parent_store_id: string | null };
type Agent = { user_id: string; display_name: string | null };

const clock = () => Date.now();

export const supportPath = (area: SupportArea) => area === "operator" ? "/operador/suporte" : "/loja/suporte";
export function SupportResponseDeadline({ deadline, area, now }: { deadline: string; area: SupportArea; now: number }) {
  const due = Date.parse(deadline);
  if (!Number.isFinite(due)) return null;
  const wait = deadlineStatus(due, now);
  return <span className={wait.late ? "support-priority" : "status-pill"} title={formatDateTime(deadline)}>
    {area === "operator" ? `Prazo de resposta ${wait.text}` : wait.late ? "Prazo de resposta vencido" : `Resposta até ${formatDateTime(deadline)}`}
  </span>;
}
export function SupportStatus({ area, status, requested = false }: { area: SupportArea; status: string; requested?: boolean }) {
  const label = status === "closed" ? "Encerrado" : status === "open"
    ? (area === "operator" ? "Aguardando atendimento" : "Aguardando resposta")
    : (area === "operator" ? requested ? "Aguardando loja" : "Respondido" : requested ? "Precisamos da sua resposta" : "Resposta recebida");
  return <span className={status === "closed" ? "status-pill" : status === "open" ? "status-pill status-pending" : "status-pill status-review"}>{label}</span>;
}

export async function SupportInbox({ client, area, query, userId, storeId, storeName, financial, payoutDisputes, selectedId, assistant, canWrite = true }: {
  client: SupabaseClient; area: SupportArea; query: URLSearchParams; userId: string;
  storeId?: string; storeName?: string; financial?: boolean; payoutDisputes?: boolean; selectedId?: string; assistant?: ReactNode; canWrite?: boolean;
}) {
  const operator = area === "operator";
  const compact = Boolean(selectedId);
  const base = supportPath(area);
  const list = new URLSearchParams(supportListQuery(query.toString(), operator));
  const active = list.get("filtro")!;
  const term = list.get("q") ?? "";
  const selectedStore = list.get("loja");
  const category = list.get("categoria");
  const owner = list.get("responsavel");
  const priority = list.get("prioridade");
  const creating = !compact && canWrite && (query.get("novo") === "1" || query.has("solicitacao") || query.has("repasse") || query.has("mensalidade"));
  let page = storeListPage(list.get("pagina") ?? undefined);
  const pageSize = 20;

  const load = (at: number) => client.rpc("support_center_page", {
    p_filter: active, p_query: term, p_store_id: selectedStore, p_category: category,
    p_owner: owner === "comigo" ? userId : supportId(owner) ?? null,
    p_unassigned: owner === "sem-responsavel", p_priority: priority, p_page: at, p_page_size: pageSize,
  });
  const [first, storeOptions, agentOptions] = await Promise.all([
    load(page),
    operator ? client.from("stores").select("id, name, city, parent_store_id").order("name").order("id").limit(500) : null,
    operator ? client.from("user_memberships").select("user_id, display_name").eq("role", "operator").eq("active", true).order("display_name").limit(100) : null,
  ]);
  let result = first;
  const last = Math.max(1, Math.ceil(((first.data as Inbox | null)?.count ?? 0) / pageSize));
  if (!first.error && page > last) {
    page = last;
    result = await load(page);
  }
  const data = result.data as Inbox | null;
  const stores = (storeOptions?.data ?? []) as Store[];
  const agents = (agentOptions?.data ?? []) as Agent[];
  const team = new Map(agents.map(item => [item.user_id, item.display_name]));
  const href = (nextPage: number, filter = active) => {
    const params = new URLSearchParams(list);
    params.delete("solicitacao");
    params.set("filtro", filter);
    if (nextPage > 1) params.set("pagina", String(nextPage));
    else params.delete("pagina");
    return base + "?" + params;
  };
  const returnQuery = href(page).split("?")[1];
  const threadHref = (id: string) => base + "/" + id + "?" + new URLSearchParams({ retorno: returnQuery });
  const newHref = href(page) + "&novo=1#novo";
  const tabs = [
    ...(!operator || active === "abertos" ? [{ key: "abertos", label: "Em andamento" }] : []),
    { key: "responder", label: operator ? "Responder" : "Aguardando resposta" },
    { key: "aguardando", label: operator ? "Respondidos" : "Respostas recebidas" },
    ...(operator ? [{ key: "pausados", label: "Pausados" }] : []),
    { key: "encerrados", label: "Encerrados" },
    { key: "todos", label: "Todos" },
  ];
  const filtersApplied = Boolean(selectedStore || category || owner || priority);
  const formError = query.get("erro");
  const now = clock();

  return <div className="support-inbox">
    {!compact && (operator ? <header className="ob-hello support-heading">
      <h1>{operator ? "Suporte às lojas" : "Chamados de suporte"}</h1>
      <div className="support-actions">
        {operator && <Link className="button-secondary" href="/operador/relatorios/atendimentos">Relatório <ArrowUpRight size={14} aria-hidden /></Link>}
        {!operator && <Link className="button-secondary" href="/loja/ajuda">Guias do app</Link>}
        <Link className="button-primary" href={newHref}>{operator ? "Escrever para uma loja" : "Novo chamado"}</Link>
      </div>
    </header> : <PageHeader title="Chamados de suporte" description="Abra um chamado ou acompanhe a conversa com a CredCompras."
      actions={<><Link className="chronicle-button" href="/loja/ajuda">Central de ajuda</Link>
        {canWrite && <Link className="chronicle-button" data-primary href={newHref}><Plus size={16} aria-hidden /> Novo chamado</Link>}</>} />)}
    {formError && <p className="form-error" role="alert">Não foi possível concluir a ação. Confira o chamado e tente novamente.</p>}
    {creating && <NewSupportCase {...{ client, operator, userId, query, stores, storeId, storeName, financial, payoutDisputes, returnQuery, threadHref, cancelHref: href(page), selectedStore }} />}
    {!compact && assistant}
    {!compact && <p className="form-microcopy support-response-note">Prazos de resposta · Crítica em 1 hora, alta em 4 horas e normal em 1 dia útil.</p>}
    <section className="support-sheet" aria-label="Chamados">
      <div className="support-toolbar">
        {!compact && (operator ? <FilterChips active={active} items={tabs.map(({ key, label }) => ({
          key, label: data ? label + " (" + (data.counts[key] ?? 0) + ")" : label, href: href(1, key),
        }))} /> : <nav className="store-support-tabs" aria-label="Situação dos chamados">
          {tabs.map(({ key, label }) => <Link key={key} href={href(1, key)} aria-current={key === active ? "page" : undefined}>
            {label}{data && <span>{data.counts[key] ?? 0}</span>}
          </Link>)}
        </nav>)}
        <form method="get" action={base} className="support-search" role="search">
          {compact ? <label>Situação<select name="filtro" defaultValue={active}>
            {tabs.map(({ key, label }) => <option key={key} value={key}>{label}{data ? " (" + (data.counts[key] ?? 0) + ")" : ""}</option>)}
          </select></label> : <input type="hidden" name="filtro" value={active} />}
          <div className="support-search-row">
            <label className="screen-reader-only" htmlFor="support-search">Buscar chamado por assunto, loja ou protocolo</label>
            <input id="support-search" name="q" defaultValue={term} type="search" maxLength={100} placeholder={operator ? "Loja ou protocolo" : "Assunto ou protocolo"} />
            <button className={operator ? "button-secondary" : "chronicle-button"} type="submit"><Search size={15} aria-hidden /> Buscar</button>
          </div>
          {operator && <details className="support-filters" open={filtersApplied}>
            <summary>Filtros{filtersApplied && " aplicados"}</summary>
            <div className="support-filter-grid">
              <label>Loja ou filial<select name="loja" defaultValue={selectedStore ?? ""}>
                <option value="">Todas</option>
                {stores.map(item => <option key={item.id} value={item.id}>{storeOption(item)}</option>)}
              </select></label>
              <label>Categoria<select name="categoria" defaultValue={category ?? ""}><option value="">Todas</option>
                {Object.entries(SUPPORT_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select></label>
              <label>Responsável<select name="responsavel" defaultValue={owner ?? ""}>
                <option value="">Todos</option><option value="comigo">Comigo</option><option value="sem-responsavel">Sem responsável</option>
                {agents.filter(item => item.user_id !== userId).map(item => <option key={item.user_id} value={item.user_id}>{item.display_name || "Operador"}</option>)}
              </select></label>
              <label>Prioridade<select name="prioridade" defaultValue={priority ?? ""}><option value="">Todas</option>
                {Object.entries(SUPPORT_PRIORITIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            </div>
            <button className="button-secondary" type="submit">Aplicar filtros</button>
          </details>}
          {(term || filtersApplied) && <Link href={base + "?filtro=" + active} className="support-reset">Limpar busca e filtros</Link>}
        </form>
      </div>
      {result.error && <ErrorNote retry>Não foi possível carregar os chamados.</ErrorNote>}
      {!result.error && !data?.items.length && <p className="empty-state support-empty">{term || filtersApplied ? "Nenhum chamado encontrado com esses filtros." : "Nenhum chamado nesta situação."}</p>}
      {data && data.items.length > 0 && <ul className="support-tickets">{data.items.map(ticket => {
        const severity = supportPriority(ticket.priority);
        return <li key={ticket.id}>
        <Link className="support-ticket" aria-current={ticket.id === selectedId ? "page" : undefined} href={threadHref(ticket.id)} prefetch={false}>
          {!operator && <span className="store-support-icon"><Headphones size={16} aria-hidden /></span>}
          <span className="support-ticket-description">
            <strong>{ticket.subject}</strong>
            <span>{[operator && ticket.store_name, operator && ticket.store_city, operator && ticket.parent_name && ("Rede " + ticket.parent_name), supportProtocol(ticket.id), ticket.protocol].filter(Boolean).join(" · ")}</span>
            <span>{[SUPPORT_CATEGORIES[ticket.category], operator && (ticket.assignee_id ? ticket.assignee_id === userId ? "Com você" : team.get(ticket.assignee_id) || "Atribuído" : "Sem responsável")].filter(Boolean).join(" · ")}</span>
          </span>
          <span className="support-ticket-state">
            {ticket.unread && <span className="support-unread">Nova mensagem</span>}
            {severity && severity !== "normal" && <span className="support-priority">Prioridade {SUPPORT_PRIORITIES[severity].toLocaleLowerCase("pt-BR")}</span>}
            {operator && ticket.paused && ticket.paused_until ? <span className="status-pill">Pausado até {formatDateTime(ticket.paused_until)}</span>
              : <SupportStatus area={area} status={ticket.status} requested={ticket.requested_reply_at === ticket.last_message_at} />}
            <time dateTime={ticket.last_message_at} title={formatDateTime(ticket.last_message_at)}>{waitLabel(ticket.last_message_at, now)}</time>
            {ticket.status === "open" && !ticket.paused && ticket.response_due_at &&
              <SupportResponseDeadline deadline={ticket.response_due_at} area={area} now={now} />}
          </span>
        </Link>
      </li>; })}</ul>}
      {!result.error && <ListPagination page={page} count={data?.count ?? 0} pageSize={pageSize} href={href} label="Páginas dos chamados" />}
    </section>
  </div>;
}

function storeOption(store: Store) {
  return [store.name, store.city, store.parent_store_id && "Filial"].filter(Boolean).join(" · ");
}

async function NewSupportCase({ client, operator, userId, query, stores, storeId, storeName, financial, payoutDisputes, returnQuery, threadHref, cancelHref, selectedStore }: {
  client: SupabaseClient; operator: boolean; userId: string; query: URLSearchParams; stores: Store[];
  storeId?: string; storeName?: string; financial?: boolean; payoutDisputes?: boolean; returnQuery: string; threadHref: (id: string) => string;
  cancelHref: string; selectedStore: string | null;
}) {
  const disputing = !operator && query.get("contestacao") === "1";
  const application = !disputing ? supportId(query.get("solicitacao")) : undefined;
  const payout = (disputing ? payoutDisputes : financial) ? supportId(query.get("repasse")) : undefined;
  const fee = !disputing && financial ? supportId(query.get("mensalidade")) : undefined;
  const reference = application
    ? { table: "applications", fields: "id, protocol, store_id", id: application, column: "application_id", category: "solicitacao", name: "Solicitação" } as const
    : payout ? { table: "store_payouts", fields: "id, created_at, store_id", id: payout, column: "payout_id", category: "repasse", name: "Repasse" } as const
    : fee ? { table: "store_fees", fields: "id, due_on, store_id", id: fee, column: "fee_id", category: "mensalidade", name: "Mensalidade" } as const
    : null;
  const selected = reference ? await client.from(reference.table).select(reference.fields).eq("id", reference.id).maybeSingle<{ id: string; protocol?: string; created_at?: string; due_on?: string; store_id: string }>() : null;
  const valid = selected?.data && (operator || selected.data.store_id === storeId) ? selected.data : null;
  const linkedCases = reference && valid ? client.from("support_tickets").select("id, subject").eq(reference.column, valid.id).eq("store_id", valid.store_id) : null;
  const duplicate = linkedCases ? await (disputing ? linkedCases.not("payout_dispute_expected_cents", "is", null) : linkedCases.neq("status", "closed"))
    .order("last_message_at", { ascending: false }).limit(1).maybeSingle<{ id: string; subject: string }>() : null;
  const refInfo = valid?.protocol ?? (valid?.due_on ? "vence " + formatDay(valid.due_on) : valid?.created_at ? "criado em " + formatDay(valid.created_at) : "");
  const current = stores.find(item => item.id === valid?.store_id);

  return <section className="support-sheet support-new" id="novo" aria-labelledby="new-support-title">
    <header className="support-heading"><h2 id="new-support-title">{disputing ? "Contestar antecipação" : operator ? "Escrever para uma loja" : "Novo chamado"}</h2><Link className={operator ? "button-secondary" : "chronicle-button"} href={cancelHref}>Cancelar</Link></header>
    {!operator && <p className="form-microcopy">Unidade atual <strong>{storeName}</strong></p>}
    {reference && valid && <p className="form-microcopy">Vínculo <strong>{reference.name} {refInfo}</strong>{current && " · " + storeOption(current)}</p>}
    {(disputing || query.has("solicitacao") || query.has("repasse") || query.has("mensalidade")) && !valid && <p className="info-banner">{disputing ? "Antecipação indisponível nesta unidade ou neste acesso." : "Registro indisponível nesta unidade ou neste acesso. Você pode abrir um chamado geral."}</p>}
    {duplicate?.data && <div className="info-banner">
      {disputing ? "Esta antecipação já tem uma contestação." : "Já existe um chamado em aberto para este registro."} <Link href={threadHref(duplicate.data.id)} className="table-link">{disputing ? "Acompanhar contestação" : `Continuar conversa sobre ${duplicate.data.subject}`}</Link>
    </div>}
    {(!disputing || (valid && !duplicate?.data)) && <SupportTicketForm
      draftKey={[userId, storeId, valid?.id, returnQuery].join(":")}
      operator={operator} payoutDispute={disputing} link={reference && valid ? { name: reference.column, id: valid.id } : undefined}
      stores={stores.map(item => ({ id: item.id, name: storeOption(item) }))}
      selectedStore={selectedStore ?? undefined} category={reference && valid ? reference.category : undefined} returnQuery={returnQuery}
    />}
  </section>;
}
