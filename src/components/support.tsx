import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReactNode } from "react";
import { ArrowLeft, LifeBuoy } from "lucide-react";
import { closeSupportTicket } from "@/app/actions/operations";
import { ErrorNote, FilterChips } from "@/components/ui";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime, waitLabel } from "@/lib/ui/labels";
import { ListPagination } from "@/components/list-pagination";
import { SupportReplyForm, SupportTicketForm } from "@/components/support-forms";
import { supportListQuery } from "@/lib/support-form-state";
import { ConfirmAction } from "@/components/confirm-action";
import { storeListPage } from "@/lib/store/list-filters";

type Area = "operator" | "store";
type Ticket = { id: string; store_id: string; application_id: string | null; subject: string; status: string; opened_by_operator: boolean; created_at: string; last_message_at: string; closed_at: string | null; first_reply_at?: string | null };

const STATUS: Record<string, { label: (area: Area) => string; tone: string }> = {
  open: { label: (area) => area === "operator" ? "Aguardando a CredMaisPay" : "Aguardando resposta", tone: "status-pending" },
  answered: { label: (area) => area === "operator" ? "Aguardando a loja" : "Respondido", tone: "status-review" },
  closed: { label: () => "Encerrado", tone: "status-declined" },
};
const ERRORS: Record<string, string> = {
  dados: "Informe o assunto (3 a 140 caracteres) e a mensagem (até 4000).",
  abrir: "Não foi possível abrir o chamado.",
  limite: "Há chamados demais em aberto para esta loja. Encerre os resolvidos antes de abrir outro.",
  mensagem: "Não foi possível enviar a mensagem (até 4000 caracteres).",
  fechar: "Não foi possível encerrar o chamado.",
};
// The operator sees tickets as a board; a plain function keeps `area` unnarrowed for the store list below.
const boardView = (area: Area): boolean => area === "operator";
const prefix = (area: Area) => area === "operator" ? "/operador" : "/loja";

export function TicketStatus({ status, area }: { status: string; area: Area }) {
  const item = STATUS[status] ?? STATUS.open;
  return <span className={`status-pill ${item.tone}`}>{item.label(area)}</span>;
}

/** Ticket list and the "new ticket" form. RLS limits a store to its own tickets. */
export async function SupportInbox({ client, area, filter, error, applicationId, stores, search, page: pageParam, storeId, userId, ownerStoreId, kpis, insights }: {
  client: SupabaseClient; area: Area; filter?: string; error?: string; applicationId?: string;
  search?: string; page?: string; storeId?: string;
  userId: string; ownerStoreId?: string;
  /** Operator only: bento cards placed before and after the ticket board (the page owns their data). */
  kpis?: ReactNode; insights?: ReactNode;
  /** Operator only: stores to open a ticket for. */
  stores?: { id: string; name: string }[];
}) {
  const active = ["abertos", "encerrados", "todos"].includes(filter ?? "") ? filter! : "abertos";
  let page = storeListPage(pageParam);
  const pageSize = 50;
  const term = queryText(search);
  const selectedStore = area === "operator" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(storeId ?? "") ? storeId! : "";
  const load = (at: number) => client.rpc("support_inbox_page", { p_filter: active, p_query: term, p_store_id: selectedStore || null, p_page: at, p_page_size: pageSize });
  let response = await load(page);
  const count = (response.data as { count?: number } | null)?.count ?? 0;
  if (!response.error && page > Math.max(1, Math.ceil(count / pageSize))) {
    page = Math.max(1, Math.ceil(count / pageSize));
    response = await load(page);
  }
  const { data, error: loadError } = response;
  const result = data as { items: Ticket[]; count: number } | null;
  const tickets = result?.items ?? [];
  const { data: storeRows } = area === "operator" ? await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", tickets.map((ticket) => ticket.store_id)) : { data: [] };
  const storeName = new Map(storeRows.map((store) => [store.id, store.name]));
  const { data: applications } = await selectByIds<{ id: string; protocol: string }>(client, "applications", "id, protocol", tickets.flatMap((ticket) => ticket.application_id ? [ticket.application_id] : []));
  const protocol = new Map(applications.map((row) => [row.id, row.protocol]));
  // First CredMaisPay reply of each store-opened ticket: shown as "respondido em X".
  const replyTime = (ticket: Ticket) => {
    const at = !ticket.opened_by_operator && ticket.first_reply_at;
    if (!at) return "";
    const minutes = Math.max(0, Math.round((Date.parse(at) - Date.parse(ticket.created_at)) / 60000));
    return ` · respondido em ${minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} dia(s)`}`;
  };
  const base = `${prefix(area)}/suporte`;
  const listHref = (nextPage: number, nextFilter = active) => {
    const params = new URLSearchParams({ filtro: nextFilter });
    if (term) params.set("q", term);
    if (selectedStore) params.set("loja", selectedStore);
    if (applicationId) params.set("solicitacao", applicationId);
    if (nextPage > 1) params.set("pagina", String(nextPage));
    return `${base}?${params}`;
  };
  const returnQuery = listHref(page).split("?")[1] ?? "";

  if (boardView(area)) {
    const columns = [
      { key: "open", title: "Esperando a CredMaisPay", hint: "Responda primeiro", empty: "Nenhuma loja esperando resposta." },
      { key: "answered", title: "Esperando a loja", hint: "Você já respondeu", empty: "Nenhum chamado esperando a loja." },
      { key: "closed", title: "Encerrados", hint: active === "abertos" ? "Veja em Encerrados" : "Resolvidos", empty: active === "abertos" ? "Use o filtro Encerrados para ver o histórico." : "Nenhum encerrado neste filtro." },
    ];
    const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "L";
    return <div className="ob-page board-page sp-page">
      <div className="ob-hello"><div><p>Chamados abertos pelas lojas e pela equipe. A loja é avisada no sininho.</p><h1>Suporte às lojas</h1></div><div className="ob-acts"><a className="ob-btn is-dark" href="#novo"><span className="ob-btn-icon"><LifeBuoy size={14} aria-hidden="true" /></span> Escrever para uma loja</a></div></div>
      {error && <div className="form-error" role="alert">{ERRORS[error] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</div>}
      {loadError && <ErrorNote retry>Não foi possível carregar os chamados.</ErrorNote>}
      <div className="ob-grid sp-grid">
      {kpis}
      <section className="ob-card sp-board" aria-label="Chamados">
      <div className="board-toolbar">
        <FilterChips active={active} items={[{ key: "abertos", label: "Em aberto", href: listHref(1, "abertos") }, { key: "encerrados", label: "Encerrados", href: listHref(1, "encerrados") }, { key: "todos", label: "Todos", href: listHref(1, "todos") }]} />
        <form method="get" className="search-form" role="search">
          <input type="hidden" name="filtro" value={active} />
          {applicationId && <input type="hidden" name="solicitacao" value={applicationId} />}
          <label className="screen-reader-only" htmlFor="support-search">Assunto, loja ou protocolo</label><input id="support-search" name="q" defaultValue={term} type="search" maxLength={100} placeholder="Assunto, loja ou protocolo" />
          <label className="screen-reader-only" htmlFor="support-store">Filtrar por loja</label><select id="support-store" name="loja" defaultValue={selectedStore}><option value="">Todas as lojas</option>{(stores ?? []).map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
          <button className="button-secondary" type="submit">Buscar</button>
        </form>
      </div>
      <div className="board">{columns.map((column) => { const cards = tickets.filter((ticket) => ticket.status === column.key); return <section key={column.key} className={`board-column is-${column.key === "open" ? "late" : column.key === "answered" ? "week" : "done"}`} aria-labelledby={`sup-${column.key}`}>
        <header><h2 id={`sup-${column.key}`}>{column.title}</h2><span>{cards.length}</span><small>{column.hint}</small></header>
        {cards.length === 0 ? <p className="board-empty">{column.empty}</p> : <ul>{cards.map((ticket) => <li key={ticket.id} className={`board-card is-${column.key === "open" ? "high" : column.key === "answered" ? "normal" : "low"}`}>
          <div className="board-card-top"><span className="board-priority">{ticket.opened_by_operator ? "Aberto pela equipe" : "Aberto pela loja"}</span><time dateTime={ticket.last_message_at}>{waitLabel(ticket.last_message_at)}</time></div>
          <h3>{ticket.subject}</h3>
          <div className="board-card-people"><span className="board-avatar">{initials(storeName.get(ticket.store_id) ?? "Loja")}</span><small>{storeName.get(ticket.store_id) ?? "Loja"}<br />última mensagem {formatDateTime(ticket.last_message_at)}{replyTime(ticket)}</small></div>
          {ticket.application_id && <div className="board-card-links"><Link className="row-subtle-link" href={`/operador/solicitacoes/${ticket.application_id}`}>Solicitação {protocol.get(ticket.application_id) ?? "vinculada"}</Link></div>}
          <div className="board-card-actions"><Link href={`${base}/${ticket.id}?retorno=${encodeURIComponent(returnQuery)}`} className="button-secondary">{column.key === "open" ? "Responder" : "Abrir"}</Link></div>
        </li>)}</ul>}
      </section>; })}</div>
      {!loadError && <ListPagination page={page} count={result?.count ?? 0} pageSize={pageSize} href={listHref} label="Páginas dos chamados" />}
      </section>
      {insights}
      <section className="detail-card board-new sp-novo" id="novo">
        <div className="form-panel-heading"><span className="form-step"><LifeBuoy size={15} /></span><div><h2>Novo chamado</h2><p>{applicationId ? "Vinculado à solicitação escolhida." : "Abra um chamado para uma loja: avisos, pendências de cadastro ou dúvidas sobre vendas."}</p></div></div>
        <SupportTicketForm draftKey={`${userId}:${ownerStoreId ?? "operator"}:${applicationId ?? "new"}:${selectedStore}:${returnQuery}`} operator applicationId={applicationId} stores={stores} returnQuery={returnQuery} />
      </section>
      </div>
    </div>;
  }

  return <div className={`page-content ${area === "store" ? "store-list-page store-support" : ""}`}>
    <div className="page-heading"><div><p className="eyebrow">{area === "operator" ? "Hoje" : "Loja"}</p><h1>{area === "operator" ? "Suporte às lojas" : "Falar com a CredMaisPay"}</h1>
      <p>{area === "operator" ? "Chamados das lojas. Responda por aqui: a loja é avisada no sininho." : "Fale com a CredMaisPay sobre solicitações, repasses, mensalidade ou o sistema. Você é avisado quando houver resposta."}</p></div><Link className="button-primary mobile-only" href="#novo"><LifeBuoy size={16} aria-hidden="true" /> Novo chamado</Link></div>
    {error && <div className="form-error mb-4" role="alert">{ERRORS[error] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</div>}
    {loadError && <ErrorNote retry>Não foi possível carregar os chamados.</ErrorNote>}
    <div className="detail-main">
      <section className="panel" id="chamados">
        <div className="panel-header"><div><h2>Chamados</h2><p>{loadError ? "Consulta indisponível" : `${result?.count ?? 0} chamado(s) neste filtro`}</p></div>{!loadError && <span className="count-pill">{result?.count ?? 0}</span>}</div>
        <form method="get" className="search-form" role="search">
          <input type="hidden" name="filtro" value={active} />
          {applicationId && <input type="hidden" name="solicitacao" value={applicationId} />}
          <label className={area === "store" ? "store-filter-field" : "screen-reader-only"} htmlFor="support-search">{area === "operator" ? "Assunto, loja ou protocolo" : "Assunto ou protocolo"}{area === "store" && <input id="support-search" name="q" defaultValue={term} type="search" maxLength={100} placeholder="Buscar chamado…" />}</label>{area === "operator" && <input id="support-search" name="q" defaultValue={term} type="search" maxLength={100} placeholder="Assunto, loja ou protocolo" />}
          {area === "operator" && <><label className="screen-reader-only" htmlFor="support-store">Filtrar por loja</label><select id="support-store" name="loja" defaultValue={selectedStore}><option value="">Todas as lojas</option>{(stores ?? []).map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></>}
          <button className="button-secondary" type="submit">Buscar</button>
          {term && <Link className="button-secondary" href={(() => { const url = new URL(listHref(1), "https://local.invalid"); url.searchParams.delete("q"); return `${url.pathname}${url.search}`; })()}>Limpar busca</Link>}
        </form>
        <FilterChips active={active} items={[{ key: "abertos", label: "Em aberto", href: listHref(1, "abertos") }, { key: "encerrados", label: "Encerrados", href: listHref(1, "encerrados") }, { key: "todos", label: "Todos", href: listHref(1, "todos") }]} />
        {!loadError && tickets.length > 0 && <p className="store-result-summary">{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, result?.count ?? 0)} de {result?.count ?? 0} chamado(s) neste filtro</p>}
        {!loadError && tickets.length === 0 && <p className="empty-state">Nenhum chamado neste filtro.{page > 1 && <> <Link className="button-secondary" href={listHref(1)}>Primeira página</Link></>}</p>}
        <ul className="action-list">{tickets.map((ticket) => <li key={ticket.id} className={`action-item ${ticket.status === "closed" ? "is-expired" : ticket.status === (area === "operator" ? "open" : "answered") ? "is-info" : ""}`}>
          <div className="min-w-0"><strong>{ticket.subject}</strong>
            <small>{area === "operator" ? `${storeName.get(ticket.store_id) ?? "Loja"} · ` : ""}{ticket.application_id ? `Solicitação ${protocol.get(ticket.application_id) ?? ""} · ` : ""}última mensagem {formatDateTime(ticket.last_message_at)}</small>
            <small><TicketStatus status={ticket.status} area={area} />{replyTime(ticket)}</small>
            {ticket.application_id && <Link className="row-subtle-link" href={`${prefix(area)}/solicitacoes/${ticket.application_id}`}>Ver solicitação {protocol.get(ticket.application_id) ?? "vinculada"}</Link>}</div>
          <Link href={`${base}/${ticket.id}?retorno=${encodeURIComponent(returnQuery)}`} className="button-secondary shrink-0">Abrir</Link>
        </li>)}</ul>
        {!loadError && <ListPagination page={page} count={result?.count ?? 0} pageSize={pageSize} href={listHref} label="Páginas dos chamados" />}
      </section>
      <section className="detail-card" id="novo">
        <div className="form-panel-heading"><span className="form-step"><LifeBuoy size={15} /></span><div><h2>Novo chamado</h2><p>{applicationId ? "Vinculado à solicitação escolhida." : "Descreva o que precisa. Não envie senhas nem dados de cartão."}</p></div></div>
        <SupportTicketForm draftKey={`${userId}:${ownerStoreId ?? "operator"}:${applicationId ?? "new"}:${selectedStore}:${returnQuery}`} operator={area === "operator"} applicationId={applicationId} stores={stores} returnQuery={returnQuery} />
        <Link className="button-secondary mobile-only" href="#chamados">Voltar aos chamados</Link>
      </section>
    </div>
  </div>;
}

/** One ticket with its messages and the reply form. */
export async function SupportThread({ client, area, id, query, userId }: {
  client: SupabaseClient; area: Area; id: string; userId: string;
  query: { aberto?: string; enviado?: string; fechado?: string; erro?: string; mensagens?: string; retorno?: string };
}) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const returnQuery = supportListQuery(query.retorno ?? "", area === "operator");
  const { data: replies } = area === "operator" ? await client.from("reply_templates").select("id, title, body").order("title").limit(200) : { data: [] };
  let messagePage = storeListPage(query.mensagens);
  const messagePageSize = 100;
  const loadMessages = (page: number) => client.from("support_messages").select("id, author_id, from_operator, body, created_at", { count: "exact" }).eq("ticket_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * messagePageSize, page * messagePageSize - 1);
  const [{ data: ticket, error: ticketError }, initialMessages] = await Promise.all([
    client.from("support_tickets").select("id, store_id, application_id, subject, status, opened_by_operator, created_at, last_message_at, closed_at").eq("id", id).maybeSingle(),
    loadMessages(messagePage),
  ]);
  if (ticketError) return <div className="page-content"><h1>Suporte</h1><ErrorNote retry>Não foi possível carregar o chamado.</ErrorNote><Link className="button-secondary" href={`${prefix(area)}/suporte`}>Voltar aos chamados</Link></div>;
  if (!ticket) notFound();
  let messageResult = initialMessages;
  if (messagePage > 1 && (messageResult.error?.code === "PGRST103" || (!messageResult.error && messagePage > Math.max(1, Math.ceil((messageResult.count ?? 0) / messagePageSize))))) {
    messagePage = messageResult.error ? 1 : Math.max(1, Math.ceil((messageResult.count ?? 0) / messagePageSize));
    messageResult = await loadMessages(messagePage);
  }
  const { data: messageRows, error, count: messageCount } = messageResult;
  const messages = [...(messageRows ?? [])].reverse();
  const [{ data: store }, { data: application }] = await Promise.all([
    client.from("stores").select("name").eq("id", ticket.store_id).maybeSingle(),
    ticket.application_id ? client.from("applications").select("protocol").eq("id", ticket.application_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const base = `${prefix(area)}/suporte`;
  const conversationHref = (page: number) => `${base}/${id}?${new URLSearchParams({ retorno: returnQuery, ...(page > 1 ? { mensagens: String(page) } : {}) })}#conversa`;
  const mine = (fromOperator: boolean) => area === "operator" ? fromOperator : !fromOperator;

  return <div className={`page-content ${area === "store" ? "store-list-page store-support" : ""}`}>
    <div className="page-heading"><div><p className="eyebrow">Suporte · {store?.name ?? "Loja"}</p><h1>{ticket.subject}</h1>
      <p className="flex flex-wrap items-center gap-2"><TicketStatus status={ticket.status} area={area} /><span>Aberto em {formatDateTime(ticket.created_at)}{ticket.opened_by_operator ? " pela CredMaisPay" : " pela loja"}</span>
        {ticket.application_id && <Link className="table-link" href={`${prefix(area)}/solicitacoes/${ticket.application_id}`}>Solicitação {application?.protocol ?? ""}</Link>}</p></div>
      <div className="inline-actions"><Link href="#responder" className="button-primary">{ticket.status === "closed" ? "Responder e reabrir" : "Responder"}</Link><Link href={`${base}?${returnQuery}`} className="button-secondary"><ArrowLeft size={14} aria-hidden="true" /> Voltar aos chamados</Link></div></div>
    {query.aberto && <div className="info-banner" role="status">Chamado aberto. {area === "operator" ? "A loja foi avisada." : "A CredMaisPay foi avisada e responde por aqui."}</div>}
    {query.enviado && <div className="info-banner" role="status">Mensagem enviada.</div>}
    {query.fechado && <div className="info-banner" role="status">Chamado encerrado. Uma nova mensagem o reabre.</div>}
    {query.erro && <div className="form-error mb-4" role="alert">{ERRORS[query.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</div>}
    {error && <ErrorNote retry>Não foi possível carregar as mensagens.</ErrorNote>}
    <section className="panel" id="conversa" style={{ scrollMarginTop: 110 }}>
      <div className="panel-header"><div><h2>Conversa</h2><p>{error ? "Consulta indisponível" : `${messageCount ?? 0} mensagem(ns) · mais recentes na primeira página`}</p></div></div>
      {messagePage > 1 && <p className="store-result-summary"><Link className="button-secondary" href={conversationHref(1)}>Ver mensagens mais recentes</Link></p>}
      {!error && messages.length === 0 && <p className="empty-state">Nenhuma mensagem neste chamado. Use o campo abaixo para responder.</p>}
      <div className="support-thread">{(messages ?? []).map((message) => <div key={message.id} className={`support-message ${mine(message.from_operator) ? "is-mine" : ""}`}>
        <small>{message.from_operator ? "CredMaisPay" : store?.name ?? "Loja"}{message.author_id === userId ? " (você)" : ""} · {formatDateTime(message.created_at)}</small>
        <p>{message.body}</p>
      </div>)}</div>
      {!error && <ListPagination page={messagePage} count={messageCount ?? 0} pageSize={messagePageSize} href={conversationHref} label="Páginas da conversa" olderLabel="Mais antigas" newerLabel="Mais recentes" />}
      <SupportReplyForm draftKey={`${userId}:${ticket.store_id}:${ticket.id}:${messagePage}`} ticketId={ticket.id} closed={ticket.status === "closed"} operator={area === "operator"} replies={replies ?? []} returnQuery={returnQuery} messagePage={messagePage} />
      {ticket.status !== "closed" && <div className="px-4 pb-4 support-close-action"><ConfirmAction action={closeSupportTicket} hidden={{ ticket_id: ticket.id }} label="Encerrar chamado" warning="Encerre quando o assunto estiver resolvido. O histórico permanece disponível e uma nova mensagem reabre o chamado." confirmLabel="Confirmo que o assunto foi resolvido" /></div>}
    </section>
  </div>;
}
