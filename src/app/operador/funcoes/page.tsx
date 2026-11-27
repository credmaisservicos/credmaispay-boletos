import Link from "next/link";
import { z } from "zod";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { requireOperatorFunction } from "@/lib/operator/context";
import { OPERATOR_FUNCTION_HOME, OPERATOR_FUNCTION_LABELS } from "@/lib/operator/function-roles";
import { formatCents, formatCpf, formatDateTime, formatDay } from "@/lib/ui/labels";
import { recordOperatorFunctionContact, replyOperatorFunctionSupport } from "./actions";

const paging = z.object({ page: z.number(), count: z.number() });
const collection = paging.extend({ items: z.array(z.object({ id: z.uuid(), installment_id: z.uuid(), protocol: z.string(),
  customer_name: z.string(), store_name: z.string(), first_overdue_on: z.string(), overdue_count: z.number(), overdue_cents: z.number(),
  last_contact_at: z.string().nullable(),
})) });
const supportList = paging.extend({ items: z.array(z.object({ id: z.uuid(), store_name: z.string(), subject: z.string(), priority: z.string(), last_message_at: z.string() })) });
const supportThread = paging.extend({ ticket: z.object({ id: z.uuid(), subject: z.string(), store_name: z.string(), can_reply: z.boolean() }),
  items: z.array(z.object({ id: z.uuid(), body: z.string(), from_operator: z.boolean(), created_at: z.string() })) });
const auditList = paging.extend({ items: z.array(z.object({ id: z.uuid(), event_type: z.string(), created_at: z.string(), application_id: z.uuid().nullable(), store_name: z.string().nullable() })) });
const auditFiles = paging.extend({ application: z.object({ protocol: z.string(), name: z.string(), cpf: z.string() }).nullable(),
  items: z.array(z.object({ id: z.uuid(), document_type: z.string(), created_at: z.string(), removed: z.boolean() })) });

type Query = { pagina?: string; chamado?: string; solicitacao?: string; salvo?: string; erro?: string };

export default async function OperatorFunctionPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { client, operatorFunction } = await requireOperatorFunction();
  const query = await searchParams;
  const page = positivePage(query.pagina);
  const ticketId = z.uuid().safeParse(query.chamado).data;
  const applicationId = z.uuid().safeParse(query.solicitacao).data;
  let content;
  if (operatorFunction === "collection") {
    const { data } = await client.rpc("operator_function_collection", { p_page: page });
    const result = collection.safeParse(data);
    content = result.success ? <>
      {result.data.items.length === 0 && <p className="ob-ghost">Nenhuma venda vencida na fila.</p>}
      <ul className="ob-list">{result.data.items.map(row => <li key={row.id}><section className="ob-card">
        <h2>{row.customer_name}</h2><p>{row.store_name} · {row.protocol}</p>
        <p>{row.overdue_count} em atraso · {formatCents(row.overdue_cents)} no valor original · desde {formatDay(row.first_overdue_on)}</p>
        {row.last_contact_at && <p className="ob-quiet">Último contato em {formatDateTime(row.last_contact_at)}</p>}
        <details><summary className="disclosure-button">Registrar contato</summary>
          <form action={recordOperatorFunctionContact} className="decision-form">
            <input type="hidden" name="sale_id" value={row.id} /><input type="hidden" name="installment_id" value={row.installment_id} />
            <input type="hidden" name="pagina" value={result.data.page} />
            <p>Registro da parcela vencida em {formatDay(row.first_overdue_on)}.</p>
            <label>Canal<select name="channel"><option value="phone">Telefone</option><option value="whatsapp">WhatsApp</option><option value="email">E-mail</option><option value="sms">SMS</option><option value="in_person">Presencial</option><option value="other">Outro</option></select></label>
            <label>Resultado<select name="outcome"><option value="no_answer">Sem resposta</option><option value="promised">Promessa de pagamento</option><option value="callback">Retornar em outra data</option><option value="paid_reported">Cliente informou pagamento</option><option value="refused">Recusou negociar</option><option value="wrong_contact">Contato incorreto</option><option value="other">Outro</option></select></label>
            <label>Data da promessa ou do retorno<input type="date" name="promised_on" /></label>
            <label>Observação<textarea name="note" maxLength={1000} /></label>
            <PendingSubmit className="button-primary">Registrar</PendingSubmit>
          </form>
        </details>
      </section></li>)}</ul>
      <ScopePagination result={result.data} />
    </> : <ErrorNote retry>Não foi possível consultar a cobrança.</ErrorNote>;
  } else if (operatorFunction === "support") {
    const { data } = await client.rpc("operator_function_support", { p_page: page, p_ticket_id: ticketId });
    const thread = supportThread.safeParse(data);
    const listing = supportList.safeParse(data);
    content = ticketId && thread.success ? <>
      <Link className="ob-chip" href={OPERATOR_FUNCTION_HOME}>Voltar aos chamados</Link>
      <section className="ob-card">
        <h2>{thread.data.ticket.subject}</h2><p>{thread.data.ticket.store_name}</p>
        <ol className="ob-list">{thread.data.items.map(message => <li key={message.id}><div>
          <strong>{message.from_operator ? "CredMaisPay" : "Loja"}</strong> · {formatDateTime(message.created_at)}<p>{message.body}</p>
        </div></li>)}</ol>
        {thread.data.ticket.can_reply && <form action={replyOperatorFunctionSupport} className="decision-form">
          <input type="hidden" name="ticket_id" value={ticketId} /><label>Resposta<textarea name="body" required maxLength={4000} /></label>
          <PendingSubmit className="button-primary">Responder no painel</PendingSubmit>
        </form>}
      </section>
      <ScopePagination result={thread.data} params={{ chamado: ticketId }} />
    </> : !ticketId && listing.success ? <>
      {listing.data.items.length === 0 && <p className="ob-ghost">Nenhum chamado aguardando resposta.</p>}
      <ul className="ob-list">{listing.data.items.map(item => <li key={item.id}><div className="ob-txt">
        <Link className="row-title" href={`${OPERATOR_FUNCTION_HOME}?chamado=${item.id}`}>{item.subject}</Link>
        <small>{item.store_name} · {formatDateTime(item.last_message_at)}</small>
      </div></li>)}</ul>
      <ScopePagination result={listing.data} />
    </> : <ErrorNote retry>Não foi possível consultar o atendimento.</ErrorNote>;
  } else {
    const { data } = await client.rpc("operator_function_audit", { p_page: page, p_application_id: applicationId });
    const files = auditFiles.safeParse(data);
    const listing = auditList.safeParse(data);
    content = applicationId && files.success && files.data.application ? <>
      <Link className="ob-chip" href={OPERATOR_FUNCTION_HOME}>Voltar à auditoria</Link>
      <section className="ob-card"><h2>{files.data.application.protocol}</h2><p>{files.data.application.name} · CPF {formatCpf(files.data.application.cpf)}</p>
        {files.data.items.length === 0 && <p className="ob-ghost">Nenhum documento registrado.</p>}
        <ul className="ob-list">{files.data.items.map(item => <li key={item.id}><div>
          <span>{item.document_type} · {formatDateTime(item.created_at)}</span>
          {item.removed ? <small>Arquivo removido pelo prazo de guarda</small> : <a className="ob-chip" href={`/api/operador/auditoria/documento/${item.id}`} target="_blank" rel="noreferrer">Abrir documento</a>}
        </div></li>)}</ul>
      </section>
      <ScopePagination result={files.data} params={{ solicitacao: applicationId }} />
    </> : !applicationId && listing.success ? <>
      {listing.data.items.length === 0 && <p className="ob-ghost">Nenhum evento de auditoria.</p>}
      <ul className="ob-list">{listing.data.items.map(item => <li key={item.id}><div>
        <span className="ob-txt"><strong>{item.event_type}</strong><small>{formatDateTime(item.created_at)}{item.store_name ? ` · ${item.store_name}` : ""}</small></span>
        {item.application_id && <Link className="ob-chip" href={`${OPERATOR_FUNCTION_HOME}?solicitacao=${item.application_id}`}>Documentos da solicitação</Link>}
      </div></li>)}</ul>
      <ScopePagination result={listing.data} />
    </> : <ErrorNote retry>Não foi possível consultar a auditoria.</ErrorNote>;
  }
  return <div className="page-content ob-page">
    <header className="ob-hello"><h1>{OPERATOR_FUNCTION_LABELS[operatorFunction]}</h1></header>
    {query.erro === "1" && <ErrorNote>Não foi possível registrar a ação. Confira os dados e tente novamente.</ErrorNote>}
    {query.salvo === "1" && <p className="info-banner" role="status">Registro salvo.</p>}
    {content}
  </div>;
}

function ScopePagination({ result, params }: { result: { page: number; count: number }; params?: Record<string, string> }) {
  return <ListPagination page={result.page} count={result.count} pageSize={25}
    href={page => `${OPERATOR_FUNCTION_HOME}?${new URLSearchParams({ ...params, pagina: String(page) })}`} />;
}
