import { QuickReplies } from "@/components/operator/quick-replies";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, LifeBuoy, Send } from "lucide-react";
import { closeSupportTicket, openSupportTicket, replySupportTicket } from "@/app/actions/operations";
import { ErrorNote, FilterChips } from "@/components/ui";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";

type Area = "operator" | "store";
type Ticket = { id: string; store_id: string; application_id: string | null; subject: string; status: string; opened_by_operator: boolean; created_at: string; last_message_at: string; closed_at: string | null };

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
const prefix = (area: Area) => area === "operator" ? "/operador" : "/loja";

export function TicketStatus({ status, area }: { status: string; area: Area }) {
  const item = STATUS[status] ?? STATUS.open;
  return <span className={`status-pill ${item.tone}`}>{item.label(area)}</span>;
}

/** Ticket list and the "new ticket" form. RLS limits a store to its own tickets. */
export async function SupportInbox({ client, area, filter, error, applicationId, stores }: {
  client: SupabaseClient; area: Area; filter?: string; error?: string; applicationId?: string;
  /** Operator only: stores to open a ticket for. */
  stores?: { id: string; name: string }[];
}) {
  const active = ["abertos", "encerrados", "todos"].includes(filter ?? "") ? filter! : "abertos";
  let query = client.from("support_tickets").select("id, store_id, application_id, subject, status, opened_by_operator, created_at, last_message_at, closed_at")
    .order("last_message_at", { ascending: false }).limit(200);
  if (active === "abertos") query = query.neq("status", "closed");
  if (active === "encerrados") query = query.eq("status", "closed");
  const { data, error: loadError } = await query;
  const tickets = (data ?? []) as Ticket[];
  const { data: storeRows } = area === "operator" ? await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", tickets.map((ticket) => ticket.store_id)) : { data: [] };
  const storeName = new Map(storeRows.map((store) => [store.id, store.name]));
  const { data: applications } = await selectByIds<{ id: string; protocol: string }>(client, "applications", "id, protocol", tickets.flatMap((ticket) => ticket.application_id ? [ticket.application_id] : []));
  const protocol = new Map(applications.map((row) => [row.id, row.protocol]));
  // First CredMaisPay reply of each store-opened ticket: shown as "respondido em X".
  const { data: operatorReplies } = await selectByIds<{ ticket_id: string; created_at: string }>(client, "support_messages", "ticket_id, created_at", tickets.filter((ticket) => !ticket.opened_by_operator).map((ticket) => ticket.id), "ticket_id", { from_operator: "true" });
  const firstReply = new Map<string, string>();
  for (const reply of operatorReplies) if (!firstReply.has(reply.ticket_id) || reply.created_at < firstReply.get(reply.ticket_id)!) firstReply.set(reply.ticket_id, reply.created_at);
  const replyTime = (ticket: Ticket) => {
    const at = firstReply.get(ticket.id);
    if (!at) return "";
    const minutes = Math.max(0, Math.round((Date.parse(at) - Date.parse(ticket.created_at)) / 60000));
    return ` · respondido em ${minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} dia(s)`}`;
  };
  const waiting = tickets.filter((ticket) => ticket.status === (area === "operator" ? "open" : "answered")).length;
  const base = `${prefix(area)}/suporte`;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">{area === "operator" ? "Painel do operador" : "Área da loja"}</p><h1>Suporte</h1>
      <p>{area === "operator" ? "Chamados das lojas. Responda por aqui: a loja é avisada no sininho." : "Fale com a CredMaisPay sobre solicitações, repasses, mensalidade ou o sistema. Você é avisado quando houver resposta."}</p></div></div>
    {error && <div className="form-error mb-4" role="alert">{ERRORS[error] ?? "Não foi possível concluir."}</div>}
    {loadError && <ErrorNote>Não foi possível carregar os chamados.</ErrorNote>}
    <div className="detail-main">
      <section className="panel">
        <div className="panel-header"><div><h2>Chamados</h2><p>{waiting ? `${waiting} aguardando ${area === "operator" ? "resposta da CredMaisPay" : "sua leitura"}` : "Nada pendente"}</p></div><span className="count-pill">{tickets.length}</span></div>
        <FilterChips active={active} items={[{ key: "abertos", label: "Em aberto", href: base }, { key: "encerrados", label: "Encerrados", href: `${base}?filtro=encerrados` }, { key: "todos", label: "Todos", href: `${base}?filtro=todos` }]} />
        {!loadError && tickets.length === 0 && <p className="empty-state">Nenhum chamado neste filtro.</p>}
        <ul className="action-list">{tickets.map((ticket) => <li key={ticket.id} className={`action-item ${ticket.status === "closed" ? "is-expired" : ticket.status === (area === "operator" ? "open" : "answered") ? "is-info" : ""}`}>
          <div className="min-w-0"><strong>{ticket.subject}</strong>
            <small>{area === "operator" ? `${storeName.get(ticket.store_id) ?? "Loja"} · ` : ""}{ticket.application_id ? `Solicitação ${protocol.get(ticket.application_id) ?? ""} · ` : ""}última mensagem {formatDateTime(ticket.last_message_at)}</small>
            <small><TicketStatus status={ticket.status} area={area} />{replyTime(ticket)}</small></div>
          <Link href={`${base}/${ticket.id}`} className="button-secondary shrink-0">Abrir</Link>
        </li>)}</ul>
      </section>
      <section className="detail-card" id="novo">
        <div className="form-panel-heading"><span className="form-step"><LifeBuoy size={15} /></span><div><h2>Novo chamado</h2><p>{applicationId ? "Vinculado à solicitação escolhida." : "Descreva o que precisa. Não envie senhas nem dados de cartão."}</p></div></div>
        <form action={openSupportTicket} className="decision-form">
          {applicationId && <input type="hidden" name="application_id" value={applicationId} />}
          {area === "operator" && !applicationId && <div className="form-field"><label htmlFor="ticket-store">Loja</label><select id="ticket-store" name="store_id" required defaultValue="">
            <option value="" disabled>Escolha a loja</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>}
          <div className="form-field"><label htmlFor="ticket-subject">Assunto</label><input id="ticket-subject" name="subject" required minLength={3} maxLength={140} /></div>
          <div className="form-field"><label htmlFor="ticket-body">Mensagem</label><textarea id="ticket-body" name="body" rows={5} required maxLength={4000} /></div>
          <button className="button-primary" type="submit"><Send size={14} /> Abrir chamado</button>
        </form>
      </section>
    </div>
  </div>;
}

/** One ticket with its messages and the reply form. */
export async function SupportThread({ client, area, id, query, userId }: {
  client: SupabaseClient; area: Area; id: string; userId: string;
  query: { aberto?: string; enviado?: string; fechado?: string; erro?: string };
}) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: replies } = area === "operator" ? await client.from("reply_templates").select("id, title, body").order("title").limit(200) : { data: [] };
  const [{ data: ticket }, { data: messages, error }] = await Promise.all([
    client.from("support_tickets").select("id, store_id, application_id, subject, status, opened_by_operator, created_at, last_message_at, closed_at").eq("id", id).maybeSingle(),
    client.from("support_messages").select("id, author_id, from_operator, body, created_at").eq("ticket_id", id).order("created_at").limit(500),
  ]);
  if (!ticket) notFound();
  const [{ data: store }, { data: application }] = await Promise.all([
    client.from("stores").select("name").eq("id", ticket.store_id).maybeSingle(),
    ticket.application_id ? client.from("applications").select("protocol").eq("id", ticket.application_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const base = `${prefix(area)}/suporte`;
  const mine = (fromOperator: boolean) => area === "operator" ? fromOperator : !fromOperator;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Suporte · {store?.name ?? "Loja"}</p><h1>{ticket.subject}</h1>
      <p className="flex flex-wrap items-center gap-2"><TicketStatus status={ticket.status} area={area} /><span>Aberto em {formatDateTime(ticket.created_at)}{ticket.opened_by_operator ? " pela CredMaisPay" : " pela loja"}</span>
        {ticket.application_id && <Link className="table-link" href={`${prefix(area)}/solicitacoes/${ticket.application_id}`}>Solicitação {application?.protocol ?? ""}</Link>}</p></div>
      <Link href={base} className="button-secondary"><ArrowLeft size={14} /> Voltar aos chamados</Link></div>
    {query.aberto && <div className="info-banner" role="status">Chamado aberto. {area === "operator" ? "A loja foi avisada." : "A CredMaisPay foi avisada e responde por aqui."}</div>}
    {query.enviado && <div className="info-banner" role="status">Mensagem enviada.</div>}
    {query.fechado && <div className="info-banner" role="status">Chamado encerrado. Uma nova mensagem o reabre.</div>}
    {query.erro && <div className="form-error mb-4" role="alert">{ERRORS[query.erro] ?? "Não foi possível concluir."}</div>}
    {error && <ErrorNote>Não foi possível carregar as mensagens.</ErrorNote>}
    <section className="panel">
      <div className="panel-header"><div><h2>Conversa</h2><p>{(messages ?? []).length} mensagem(ns)</p></div></div>
      <div className="support-thread">{(messages ?? []).map((message) => <div key={message.id} className={`support-message ${mine(message.from_operator) ? "is-mine" : ""}`}>
        <small>{message.from_operator ? "CredMaisPay" : store?.name ?? "Loja"}{message.author_id === userId ? " (você)" : ""} · {formatDateTime(message.created_at)}</small>
        <p>{message.body}</p>
      </div>)}</div>
      <form action={replySupportTicket} className="decision-form border-t border-line p-4">
        <input type="hidden" name="ticket_id" value={ticket.id} />
        <div className="form-field"><label htmlFor="reply-body">{ticket.status === "closed" ? "Responder (reabre o chamado)" : "Responder"}</label>{area === "operator" && <QuickReplies target="reply-body" replies={replies ?? []} />}<textarea id="reply-body" name="body" rows={4} required maxLength={4000} /></div>
        <div className="inline-actions"><button className="button-primary" type="submit"><Send size={14} /> Enviar</button></div>
      </form>
      {ticket.status !== "closed" && <form action={closeSupportTicket} className="px-4 pb-4"><input type="hidden" name="ticket_id" value={ticket.id} /><button className="button-secondary" type="submit">Encerrar chamado</button></form>}
    </section>
  </div>;
}
