import Link from "next/link";
import { notFound } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ModalAction } from "@/components/modal-action";
import { ArrowLeft, Paperclip } from "lucide-react";
import { closeSupportTicket, manageSupportCase, reopenSupportTicket, updateSupportTicket } from "@/app/actions/operations";
import { ConfirmAction } from "@/components/confirm-action";
import { ListPagination } from "@/components/list-pagination";
import { OperatorCustomerDuplicateReview } from "@/components/operator/customer-duplicate-review";
import { AttachmentUpload, InternalNotes, TeamAssign, UPLOAD_FLAGS, type InternalNote, type TeamOperator } from "@/components/operator/service-panels";
import { PendingSubmit } from "@/components/pending-submit";
import { StoreToast } from "@/components/store/store-toast";
import { SupportReplyForm, SupportConversationView } from "@/components/support-forms";
import { SupportResponseDeadline, SupportStatus, supportPath, type SupportArea } from "@/components/support-inbox";
import { ErrorNote } from "@/components/ui";
import { contactLinks } from "@/lib/operator/service-rules.mjs";
import { DUPLICATE_REVIEW_SUBJECT } from "@/lib/store/customer-duplicate-review";
import { storeListPage } from "@/lib/store/list-filters";
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, supportCategory, supportId, supportListQuery, supportPriority, supportProtocol } from "@/lib/support-form-state";
import { supportGuideReplies } from "@/lib/support-knowledge.mjs";
import { formatCents, formatDay, formatDateTime } from "@/lib/ui/labels";

type Area = SupportArea;
const clock = () => Date.now();
const EVENT_LABELS: Record<string, string> = {
  assigned: "Responsável atualizado", priority: "Prioridade atualizada", category: "Categoria atualizada",
  paused: "Chamado pausado", resumed: "Chamado retomado", closed: "Chamado encerrado",
  reopened: "Chamado reaberto", rated: "Avaliação recebida",
};
const ERRORS: Record<string, string> = {
  fechar: "Não foi possível encerrar o chamado.",
  reabrir: "Não foi possível reabrir o chamado.",
  permissao: "Esta ação não está disponível para seu acesso.",
  gestao: "Não foi possível atualizar o chamado. Verifique a situação e tente novamente.",
  classificar: "Não foi possível salvar responsável, categoria e prioridade.",
};

/** One ticket with its messages and the reply form. */
export async function SupportThread({ client, area, id, query, userId, financial, canWrite = true }: {
  client: SupabaseClient; area: Area; id: string; userId: string; financial?: boolean; canWrite?: boolean;
  query: { aberto?: string; existente?: string; enviado?: string; fechado?: string; erro?: string; mensagens?: string; retorno?: string; anexo?: string; reaberto?: string; equipe?: string; nota?: string; gestao?: string };
}) {
  if (!supportId(id)) notFound();
  const returnQuery = supportListQuery(typeof query.retorno === "string" ? query.retorno : "", area === "operator");
  let messagePage = storeListPage(query.mensagens);
  const messagePageSize = 100;
  const loadMessages = (page: number) => client.from("support_messages").select("id, author_id, from_operator, body, created_at", { count: "exact" }).eq("ticket_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * messagePageSize, page * messagePageSize - 1);
  const [{ data: ticket, error: ticketError }, initialMessages, { data: replies }] = await Promise.all([
    client.from("support_tickets").select("id, store_id, application_id, subject, status, opened_by_operator, created_at, last_message_at, requested_reply_at, paused_until, rating, rating_comment, payout_id, fee_id, payout_dispute_expected_cents").eq("id", id).maybeSingle(),
    loadMessages(messagePage),
    area === "operator" ? client.from("reply_templates").select("id, title, body").order("title").limit(200) : { data: [] },
  ]);
  if (ticketError) return <div className="page-content"><h1>Suporte</h1><ErrorNote retry>Não foi possível carregar o chamado.</ErrorNote><Link className="button-secondary" href={supportPath(area)}>Voltar aos chamados</Link></div>;
  if (!ticket) notFound();
  let messageResult = initialMessages;
  if (messagePage > 1 && (messageResult.error?.code === "PGRST103" || (!messageResult.error && messagePage > Math.max(1, Math.ceil((messageResult.count ?? 0) / messagePageSize))))) {
    messagePage = messageResult.error ? 1 : Math.max(1, Math.ceil((messageResult.count ?? 0) / messagePageSize));
    messageResult = await loadMessages(messagePage);
  }
  const { data: messageRows, error, count: messageCount } = messageResult;
  const messages = [...(messageRows ?? [])].reverse();
  const [{ data: store }, { data: application }] = await Promise.all([
    client.from("stores").select(area === "operator" ? "name, phone, whatsapp, responsible_name, responsible_phone" : "name").eq("id", ticket.store_id).maybeSingle<{ name: string; phone?: string | null; whatsapp?: string | null; responsible_name?: string | null; responsible_phone?: string | null }>(),
    ticket.application_id ? client.from("applications").select("protocol").eq("id", ticket.application_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  // Files of the conversation (both sides) and the operator-only team data. Each read fails alone: the thread still opens.
  const operatorSide = area === "operator";
  const expectedCents = ticket.payout_dispute_expected_cents;
  const dispute = expectedCents != null;
  const [{ data: files, error: filesError }, workflow, operatorRows, noteRows, payout, fee, events, responseDeadline] = await Promise.all([
    client.from("support_attachments").select("id, file_name, from_operator, created_at").eq("ticket_id", id).order("created_at"),
    client.from("support_tickets").select("assignee_id, category, priority").eq("id", id).maybeSingle(),
    operatorSide ? client.from("user_memberships").select("user_id, display_name, operator_role").eq("role", "operator").eq("active", true).limit(100) : null,
    operatorSide ? client.from("operator_internal_notes").select("id, body, created_at, author_id").eq("entity", "support_ticket").eq("entity_id", id).order("created_at") : null,
    (operatorSide || financial || dispute) && ticket.payout_id ? client.from("store_payouts").select("created_at, amount_cents").eq("id", ticket.payout_id).maybeSingle() : null,
    (operatorSide || financial) && ticket.fee_id ? client.from("store_fees").select("due_on").eq("id", ticket.fee_id).maybeSingle() : null,
    client.from("support_ticket_events").select("id, event_type, created_at").eq("ticket_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50),
    ticket.status === "open" ? client.rpc("support_response_deadline", { p_id: id }) : { data: null },
  ]);
  const operators = ((operatorRows?.data ?? []) as (TeamOperator & { operator_role?: string | null })[])
    .filter(operator => !dispute || operator.operator_role === "admin" || operator.operator_role === "finance");
  const authors = new Map(operators.map((item) => [item.user_id, item.display_name || "Operador"]));
  const base = supportPath(area);
  const phoneNote = "Olá! Aqui é a CredMaisPay, sobre o seu chamado de suporte.";
  const responsible = contactLinks(store?.responsible_phone, store?.responsible_name ?? "", phoneNote);
  const storeLine = contactLinks(store?.whatsapp ?? store?.phone, "", phoneNote);
  const conversationHref = (page: number) => `${base}/${id}?${new URLSearchParams({ retorno: returnQuery, ...(page > 1 ? { mensagens: String(page) } : {}) })}#conversa`;
  const mine = (fromOperator: boolean) => area === "operator" ? fromOperator : !fromOperator;

  const now = clock();
  const paused = operatorSide && ticket.status !== "closed" && Boolean(ticket.paused_until && Date.parse(ticket.paused_until) > now);
  const category = supportCategory(workflow?.data?.category);
  const priority = supportPriority(workflow?.data?.priority);
  const quickReplies = operatorSide ? [...supportGuideReplies(category), ...(replies ?? [])] : [];
  const eventsFound = events.data ?? [];
  const latestActivity = [
    { key: "opened", label: "Chamado aberto", at: ticket.created_at },
    ...messages.map(message => ({ key: message.id, label: message.from_operator ? "Mensagem da CredMaisPay" : "Mensagem da loja", at: message.created_at })),
    ...(files ?? []).map(file => ({ key: file.id, label: "Arquivo anexado", at: file.created_at })),
    ...eventsFound.map(event => ({ key: "event-" + event.id, label: EVENT_LABELS[event.event_type] ?? "Chamado atualizado", at: event.created_at })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20);
  const lastIncoming = messages.findLast(message => !mine(message.from_operator));
  const latestVisible = messagePage === 1 && !error && lastIncoming ? lastIncoming.created_at : null;
  const contextHref = ticket.payout_id && payout?.data
    ? operatorSide ? "/operador/repasses" : "/loja/repasses"
    : ticket.fee_id && fee?.data ? operatorSide ? "/operador/mensalidades" : "/loja/mensalidade#mensalidade-" + ticket.fee_id : null;

  return <article className="support-conversation">
    <SupportConversationView ticketId={id} through={latestVisible} latestAt={messagePage === 1 ? ticket.last_message_at : null} />
    <header className="support-thread-heading support-sheet">
      <Link href={base + "?" + returnQuery} className={operatorSide ? "button-secondary support-back" : "chronicle-button support-back"}><ArrowLeft size={14} aria-hidden /> Voltar aos chamados</Link>
      <p>{supportProtocol(ticket.id)} · {store?.name ?? "Loja"}</p>
      <h1 id="support-thread-title" tabIndex={-1}>{ticket.subject}</h1>
      <div className="support-thread-meta">
        <SupportStatus status={ticket.status} area={area} requested={ticket.requested_reply_at === ticket.last_message_at} />
        {category && <span>{SUPPORT_CATEGORIES[category]}</span>}
        <span>Atualizado em {formatDateTime(ticket.last_message_at)}</span>
        {paused && <span>Em pausa até {formatDateTime(ticket.paused_until)}</span>}
        {priority && priority !== "normal" && <span className="support-priority">Prioridade {SUPPORT_PRIORITIES[priority].toLocaleLowerCase("pt-BR")}</span>}
        {!paused && typeof responseDeadline.data === "string" && <SupportResponseDeadline deadline={responseDeadline.data} area={area} now={now} />}
        {operatorSide && workflow?.data?.assignee_id && <span>Respons?vel {authors.get(workflow.data.assignee_id) ?? "Operador"}</span>}
      </div>
      {application?.protocol && <Link className="table-link" href={(operatorSide ? "/operador" : "/loja") + "/solicitacoes/" + ticket.application_id}>Solicitação {application.protocol}</Link>}
      {contextHref && <Link href={contextHref} className="table-link">{payout?.data ? "Repasse de " + formatDay(payout.data.created_at) : "Mensalidade com vencimento em " + formatDay(fee?.data?.due_on ?? null)}</Link>}
      {dispute && <p>Valor esperado pela loja {formatCents(Number(expectedCents))}{payout?.data && ` · Valor da antecipação ${formatCents(Number(payout.data.amount_cents))}`}</p>}
    </header>
    {operatorSide && ticket.subject === DUPLICATE_REVIEW_SUBJECT && <OperatorCustomerDuplicateReview client={client} ticketId={id} />}
    {query.aberto && <div className="info-banner" role="status">Chamado aberto. {area === "operator" ? "A loja foi avisada." : "A CredMaisPay foi avisada e responde por aqui."}</div>}
    {query.existente && <div className="info-banner" role="status">Esta antecipação já tem uma contestação. Use a conversa para enviar informações e arquivos.</div>}
    {query.enviado && (operatorSide ? <div className="info-banner" role="status">Mensagem enviada.</div> : <StoreToast key={ticket.last_message_at} message="Mensagem enviada." focusTargetId={messages.length ? "support-last-message" : "support-thread-title"} />)}
    {query.fechado && <div className="info-banner" role="status">Chamado encerrado. Uma nova mensagem o reabre.</div>}
    {query.reaberto && <div className="info-banner" role="status">Conversa reaberta.</div>}
    {query.gestao && <div className="info-banner" role="status">{query.gestao === "avaliar" ? "Avaliação registrada." : query.gestao === "escalonar" ? "Chamado agora tem prioridade alta." : query.gestao === "retomar" ? "Chamado retomado." : "Chamado pausado."}</div>}
    {query.equipe && <div className="info-banner" role="status">Responsável, assunto e prioridade salvos.</div>}
    {query.nota === "1" && <div className="info-banner" role="status">Nota interna salva. Só a equipe vê.</div>}
    {query.nota === "erro" && <div className="form-error mb-4" role="alert">Não foi possível salvar a nota.</div>}
    {query.anexo === "1" ? <div className="info-banner" role="status">Arquivo enviado.</div> : query.anexo && <div className="form-error mb-4" role="alert">{UPLOAD_FLAGS[query.anexo] ?? UPLOAD_FLAGS.erro}</div>}
    {query.erro && <div className="form-error mb-4" role="alert">{ERRORS[query.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</div>}
    {error && <ErrorNote retry>Não foi possível carregar as mensagens.</ErrorNote>}
    <section className="support-sheet support-messages" id="conversa" aria-label="Conversa">
      {!operatorSide && <h2 className="store-support-chat-title">Conversa</h2>}
      {messagePage > 1 && <p className="store-result-summary"><Link className="button-secondary" href={conversationHref(1)}>Ver mensagens mais recentes</Link></p>}
      {!error && messages.length === 0 && <p className="empty-state">Nenhuma mensagem neste chamado. Use o campo abaixo para responder.</p>}
      <div className="support-thread support-message-stack" id="support-message-history" role="region" tabIndex={0} aria-label="Histórico de mensagens">{messages.map((message, index) => <div key={message.id} id={index === messages.length - 1 ? "support-last-message" : undefined} tabIndex={index === messages.length - 1 ? -1 : undefined} className={`support-message ${mine(message.from_operator) ? "is-mine" : ""}`}>
        <small>{message.from_operator ? "CredMaisPay" : store?.name ?? "Loja"}{message.author_id === userId ? " (você)" : ""} · {formatDateTime(message.created_at)}</small>
        <p>{message.body}</p>
      </div>)}</div>
      {!error && <ListPagination page={messagePage} count={messageCount ?? 0} pageSize={messagePageSize} href={conversationHref} label="Páginas da conversa" olderLabel="Mais antigas" newerLabel="Mais recentes" />}
      {files?.length ? <details className="support-tools">
        <summary>Arquivos da conversa ({files.length})</summary>
        <ul className="svc-files">{files.map(file => <li key={file.id}>
          <a className="button-secondary" href={"/api/suporte/anexo/" + file.id} target="_blank" rel="noreferrer">{file.file_name}</a>
          <small>{file.from_operator ? "CredMaisPay" : store?.name ?? "Loja"} · {formatDateTime(file.created_at)}</small>
        </li>)}</ul>
      </details> : null}
      {filesError && <ErrorNote>Não foi possível carregar os arquivos da conversa.</ErrorNote>}
      {canWrite && <SupportReplyForm draftKey={[userId, ticket.store_id, ticket.id].join(":")} ticketId={ticket.id} closed={ticket.status === "closed"}
        operator={operatorSide} replies={quickReplies} returnQuery={returnQuery} messagePage={messagePage}
        replyVars={{ nome: store?.responsible_name ?? undefined, loja: store?.name, protocolo: application?.protocol ?? undefined }} />}
      {canWrite && ticket.status !== "closed" && (operatorSide ? <details className="support-tools" open={Boolean(query.anexo && query.anexo !== "1")}>
        <summary>Anexar arquivo</summary>
        <AttachmentUpload action="/api/suporte/anexo" field="ticket_id" id={ticket.id} label="Arquivo da conversa" returnQuery={returnQuery} />
      </details> : <ModalAction key={query.anexo ?? "anexo"} label={<><Paperclip size={16} aria-hidden /> Anexar arquivo</>} title="Anexar arquivo à conversa"
        triggerClassName="chronicle-button" defaultOpen={Boolean(query.anexo && query.anexo !== "1")}>
        <AttachmentUpload action="/api/suporte/anexo" field="ticket_id" id={ticket.id} label="Arquivo da conversa" returnQuery={returnQuery} />
      </ModalAction>)}
    </section>
    <aside className="support-thread-tools" aria-label="Ferramentas do chamado">
    {operatorSide && ticket.status !== "closed" && <section className="support-sheet support-side-card" aria-label="Ações do atendimento">
      <h2>Ações do atendimento</h2>
      <form action={manageSupportCase} className="support-control-actions">
        <input type="hidden" name="ticket_id" value={ticket.id} />
        <input type="hidden" name="return_query" value={returnQuery} />
        {(!paused && priority && priority !== "critica") && <PendingSubmit className="button-secondary" name="operation" value="escalonar" pendingLabel="Atualizando…">Escalonar prioridade</PendingSubmit>}
        {paused ? <PendingSubmit className="button-secondary" name="operation" value="retomar" pendingLabel="Retomando…">Retomar chamado</PendingSubmit>
          : <details><summary>Pausar chamado</summary>
            <div className="support-actions"><PendingSubmit className="button-secondary" name="operation" value="pausar_1h" pendingLabel="Pausando…">1 hora</PendingSubmit>
              <PendingSubmit className="button-secondary" name="operation" value="pausar_24h" pendingLabel="Pausando…">24 horas</PendingSubmit></div>
            <p className="form-microcopy">O chamado volta para a fila ao fim da pausa ou se a loja responder.</p>
          </details>}
      </form>
    </section>}
    {canWrite && <details className="support-sheet support-tools support-management" open={Boolean(query.equipe || query.nota)}>
      <summary>{operatorSide ? "Organizar chamado" : "Gerenciar chamado"}</summary>
      {operatorSide && <div className="svc-stack">
      <section className="svc-panel" aria-label="Atalhos da loja"><h3>Atalhos da loja</h3>
        <div className="svc-row"><Link className="button-secondary" href={`/operador/lojas/${ticket.store_id}`}>Ficha da loja</Link>
          {responsible && <><a className="button-secondary" href={responsible.wa} target="_blank" rel="noreferrer">WhatsApp do responsável</a><a className="button-secondary" href={responsible.tel}>Ligar para o responsável</a></>}
          {storeLine && <a className="button-secondary" href={storeLine.wa} target="_blank" rel="noreferrer">WhatsApp da loja</a>}</div>
        {!responsible && !storeLine && <p className="form-microcopy">Nenhum telefone cadastrado para esta loja.</p>}</section>
      <TeamAssign action={updateSupportTicket} legend="Responsável e transferência" hidden={{ ticket_id: ticket.id, return_query: returnQuery }} operators={operators} current={workflow?.error || !workflow?.data ? undefined : workflow.data.assignee_id ?? null}>
        <label htmlFor="ticket-category">Assunto<select id="ticket-category" name="category" defaultValue={workflow?.data?.category ?? "outro"}>{Object.entries(SUPPORT_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label htmlFor="ticket-priority">Prioridade<select id="ticket-priority" name="priority" defaultValue={priority ?? "normal"}>
          {Object.entries(SUPPORT_PRIORITIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      </TeamAssign>
      <InternalNotes entity="support_ticket" entityId={ticket.id} notes={noteRows?.error ? null : (noteRows?.data ?? []) as InternalNote[]} authors={authors} hidden={{ return_query: returnQuery }} />
      </div>}
      {ticket.status === "closed"
        ? <form action={reopenSupportTicket}>
          <input type="hidden" name="ticket_id" value={ticket.id} />
          <input type="hidden" name="return_query" value={returnQuery} />
          <PendingSubmit className="button-secondary" pendingLabel="Reabrindo…">Reabrir conversa</PendingSubmit>
        </form>
        : <ConfirmAction action={closeSupportTicket} hidden={{ ticket_id: ticket.id, return_query: returnQuery }} label="Encerrar chamado"
          warning="Encerre quando o assunto estiver resolvido. O histórico continua disponível." confirmLabel="Confirmo que o assunto foi resolvido" />}
    </details>}
    <details className="support-sheet support-tools">
      <summary>Histórico do chamado</summary>
      {events.error && <ErrorNote>Parte do histórico está indisponível.</ErrorNote>}
      <ol className="support-activity">{latestActivity.map(item => <li key={item.key}>
        <span>{item.label}</span><time dateTime={item.at}>{formatDateTime(item.at)}</time>
      </li>)}</ol>
    </details>
    {(ticket.rating || (!operatorSide && canWrite && ticket.status === "closed")) && <section className="support-sheet support-side-card">
      <h2>Avaliação do atendimento</h2>
      {ticket.rating ? <div><strong>{ticket.rating} de 5</strong>{ticket.rating_comment && <p>{ticket.rating_comment}</p>}</div>
        : <form action={manageSupportCase} className="support-ticket-form">
          <input type="hidden" name="ticket_id" value={ticket.id} />
          <input type="hidden" name="return_query" value={returnQuery} />
          <input type="hidden" name="operation" value="avaliar" />
          <label>Nota<select name="rating" required defaultValue=""><option value="" disabled>Escolha de 1 a 5</option>
            {[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value} de 5</option>)}</select></label>
          <label>Comentário (opcional)<textarea name="comment" rows={2} maxLength={500} /></label>
          <PendingSubmit className="button-secondary" pendingLabel="Enviando…">Enviar avaliação</PendingSubmit>
        </form>}
    </section>}
    </aside>
  </article>;
}
