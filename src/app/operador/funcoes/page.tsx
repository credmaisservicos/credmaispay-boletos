import Link from "next/link";
import { z } from "zod";
import { AdminAlert, AdminEmpty, AdminHeading, AdminPagination, AdminPanel, AdminScreen, AdminBadge, AdminTable } from "@/components/operator/admin-ui";
import { requireOperatorFunction } from "@/lib/operator/context";
import { OPERATOR_FUNCTION_HOME, OPERATOR_FUNCTION_LABELS } from "@/lib/operator/function-roles";
import { formatCents, formatCpf, formatDateTime, formatDay } from "@/lib/ui/labels";
import { recordOperatorFunctionContact, replyOperatorFunctionSupport } from "./actions";
import "./operator-functions.css";

const paging = z.object({ page: z.number(), count: z.number() });
const collection = paging.extend({ items: z.array(z.object({ id: z.uuid(), installment_id: z.uuid(), protocol: z.string(),
  customer_name: z.string(), store_name: z.string(), first_overdue_on: z.string(), overdue_count: z.number(), overdue_cents: z.number(), last_contact_at: z.string().nullable(),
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
  const page = Math.min(100000, Math.max(1, Math.floor(Number(query.pagina) || 1)));
  const ticketId = z.uuid().safeParse(query.chamado).data;
  const applicationId = z.uuid().safeParse(query.solicitacao).data;
  let content;

  if (operatorFunction === "collection") {
    const { data, error } = await client.rpc("operator_function_collection", { p_page: page });
    const result = collection.safeParse(data);
    content = error || !result.success ? <AdminAlert tone="danger">Não foi possível consultar a cobrança. Atualize a página e tente novamente.</AdminAlert> : <>
      <AdminPanel title="Parcelas vencidas" description={`${result.data.count} registro(s) na fila`}>
        {!result.data.items.length ? <AdminEmpty title="Nenhuma parcela vencida na fila" description="Novos casos aparecem aqui quando entram na cobrança." /> :
          <AdminTable label="Parcelas vencidas para contato"><thead><tr><th>Cliente e venda</th><th>Atraso</th><th>Último contato</th><th>Ação</th></tr></thead><tbody>
            {result.data.items.map((row) => <tr key={row.id}>
              <td><strong>{row.customer_name}</strong><span>{row.store_name} · {row.protocol}</span></td>
              <td><strong>{row.overdue_count} parcela(s) · {formatCents(row.overdue_cents)}</strong><span>Desde {formatDay(row.first_overdue_on)}</span></td>
              <td>{row.last_contact_at ? formatDateTime(row.last_contact_at) : <span className="a2-muted">Ainda sem contato</span>}</td>
              <td><details className="a2-function-disclosure"><summary className="a2-button">Registrar contato</summary><form action={recordOperatorFunctionContact} className="a2-function-form">
                <input type="hidden" name="sale_id" value={row.id} /><input type="hidden" name="installment_id" value={row.installment_id} /><input type="hidden" name="pagina" value={result.data.page} />
                <label>Canal<select name="channel"><option value="phone">Telefone</option><option value="whatsapp">WhatsApp</option><option value="email">E-mail</option><option value="sms">SMS</option><option value="in_person">Presencial</option><option value="other">Outro</option></select></label>
                <label>Resultado<select name="outcome"><option value="no_answer">Sem resposta</option><option value="promised">Promessa de pagamento</option><option value="callback">Retornar em outra data</option><option value="paid_reported">Cliente informou pagamento</option><option value="refused">Recusou negociar</option><option value="wrong_contact">Contato incorreto</option><option value="other">Outro</option></select></label>
                <label>Data combinada<input type="date" name="promised_on" /></label><label className="is-full">Observação<textarea name="note" maxLength={1000} rows={3} /></label>
                <button className="a2-button is-primary" type="submit">Salvar contato</button>
              </form></details></td>
            </tr>)}
          </tbody></AdminTable>}
      </AdminPanel>
      <ScopePagination result={result.data} />
    </>;
  } else if (operatorFunction === "support") {
    const { data, error } = await client.rpc("operator_function_support", { p_page: page, p_ticket_id: ticketId ?? null });
    const thread = supportThread.safeParse(data);
    const listing = supportList.safeParse(data);
    content = error ? <AdminAlert tone="danger">Não foi possível consultar o atendimento. Atualize a página e tente novamente.</AdminAlert> : ticketId && thread.success ? <>
      <Link className="a2-button" href={OPERATOR_FUNCTION_HOME}>← Todos os chamados</Link>
      <AdminPanel title={thread.data.ticket.subject} description={thread.data.ticket.store_name}>
        {!thread.data.items.length ? <AdminEmpty title="Ainda não há mensagens" /> : <ol className="a2-function-thread">{thread.data.items.map((message) => <li key={message.id} className={message.from_operator ? "is-operator" : "is-store"}>
          <div><header><strong>{message.from_operator ? "CredMaisPay" : thread.data.ticket.store_name}</strong><time>{formatDateTime(message.created_at)}</time></header><p>{message.body}</p></div>
        </li>)}</ol>}
        {thread.data.ticket.can_reply ? <form action={replyOperatorFunctionSupport} className="a2-function-reply"><input type="hidden" name="ticket_id" value={ticketId} /><label>Responder à loja<textarea name="body" required maxLength={4000} rows={4} /></label><button className="a2-button is-primary" type="submit">Enviar resposta</button></form> : <AdminAlert tone="info">Este chamado está encerrado para respostas.</AdminAlert>}
      </AdminPanel>
      <ScopePagination result={thread.data} params={{ chamado: ticketId }} />
    </> : !ticketId && listing.success ? <>
      <AdminPanel title="Chamados aguardando resposta" description={`${listing.data.count} chamado(s)`}>
        {!listing.data.items.length ? <AdminEmpty title="Nenhum chamado aguardando resposta" /> : <AdminTable label="Chamados de atendimento"><thead><tr><th>Assunto</th><th>Loja</th><th>Prioridade</th><th>Última mensagem</th><th></th></tr></thead><tbody>{listing.data.items.map((item) => <tr key={item.id}>
          <td><Link className="a2-text-link" href={`${OPERATOR_FUNCTION_HOME}?chamado=${item.id}`}>{item.subject}</Link></td><td>{item.store_name}</td><td><AdminBadge tone={item.priority === "urgent" || item.priority === "high" ? "warning" : "neutral"}>{item.priority}</AdminBadge></td><td>{formatDateTime(item.last_message_at)}</td><td><Link className="a2-button" href={`${OPERATOR_FUNCTION_HOME}?chamado=${item.id}`}>Abrir</Link></td>
        </tr>)}</tbody></AdminTable>}
      </AdminPanel><ScopePagination result={listing.data} />
    </> : <AdminAlert tone="danger">Não foi possível consultar os chamados.</AdminAlert>;
  } else {
    const { data, error } = await client.rpc("operator_function_audit", { p_page: page, p_application_id: applicationId ?? null });
    const files = auditFiles.safeParse(data);
    const listing = auditList.safeParse(data);
    content = error ? <AdminAlert tone="danger">Não foi possível consultar a auditoria.</AdminAlert> : applicationId && files.success && files.data.application ? <>
      <Link className="a2-button" href={OPERATOR_FUNCTION_HOME}>← Eventos de auditoria</Link>
      <AdminPanel title={`Solicitação ${files.data.application.protocol}`} description={`${files.data.application.name} · CPF ${formatCpf(files.data.application.cpf)}`}>
        {!files.data.items.length ? <AdminEmpty title="Nenhum documento registrado" /> : <AdminTable label="Documentos auditados"><thead><tr><th>Documento</th><th>Data</th><th>Arquivo</th></tr></thead><tbody>{files.data.items.map((item) => <tr key={item.id}><td>{item.document_type}</td><td>{formatDateTime(item.created_at)}</td><td>{item.removed ? <AdminBadge tone="neutral">Removido pelo prazo de guarda</AdminBadge> : <a className="a2-text-link" href={`/api/operador/auditoria/documento/${item.id}`} target="_blank" rel="noreferrer">Abrir documento ↗</a>}</td></tr>)}</tbody></AdminTable>}
      </AdminPanel><ScopePagination result={files.data} params={{ solicitacao: applicationId }} />
    </> : !applicationId && listing.success ? <>
      <AdminPanel title="Eventos recentes" description={`${listing.data.count} evento(s) registrados`}>
        {!listing.data.items.length ? <AdminEmpty title="Nenhum evento de auditoria" /> : <AdminTable label="Eventos de auditoria"><thead><tr><th>Evento</th><th>Loja</th><th>Data</th><th></th></tr></thead><tbody>{listing.data.items.map((item) => <tr key={item.id}><td><strong>{item.event_type}</strong></td><td>{item.store_name ?? "—"}</td><td>{formatDateTime(item.created_at)}</td><td>{item.application_id && <Link className="a2-text-link" href={`${OPERATOR_FUNCTION_HOME}?solicitacao=${item.application_id}`}>Ver documentos</Link>}</td></tr>)}</tbody></AdminTable>}
      </AdminPanel><ScopePagination result={listing.data} />
    </> : <AdminAlert tone="danger">Não foi possível interpretar o resultado da auditoria.</AdminAlert>;
  }

  return <AdminScreen width="wide"><AdminHeading eyebrow="Operação · Acesso por função" title={OPERATOR_FUNCTION_LABELS[operatorFunction]} description={operatorFunction === "collection" ? "Acompanhe parcelas e registre cada tentativa de contato." : operatorFunction === "support" ? "Responda às solicitações das lojas em uma fila única." : "Consulte eventos registrados e abra documentos com acesso auditado."} />
    {query.erro === "1" && <AdminAlert tone="danger">Não foi possível salvar. Confira os dados e tente novamente.</AdminAlert>}{query.salvo === "1" && <AdminAlert tone="success">Registro salvo.</AdminAlert>}{content}
  </AdminScreen>;
}

function ScopePagination({ result, params }: { result: { page: number; count: number }; params?: Record<string, string> }) {
  return <AdminPagination page={result.page} count={result.count} pageSize={25} label="Páginas" href={(next) => `${OPERATOR_FUNCTION_HOME}?${new URLSearchParams({ ...params, pagina: String(next) })}`} />;
}
