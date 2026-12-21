import { cpfHref, documentTerm, searchTerm } from "@/lib/security/document-ref.mjs";
import { caseFocusedItems } from "@/lib/case-followup.mjs";
import Link from "next/link";
import { BULK_REPLY_LIMIT } from "@/lib/operator/bulk-reply";
import { z } from "zod";
import { answerCustomerRequest, answerSelectedRequests, updateCustomerRequest } from "@/app/actions/customer-requests";
import { addInternalNote } from "@/app/actions/operations";
import { contactLinks, slaStatus } from "@/lib/operator/service-rules.mjs";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { formatCpf, formatDateTime, waitLabel } from "@/lib/ui/labels";
import { maskCpfLastTwo } from "@/lib/ui/masks";
import type { RequestEvent } from "@/lib/customer/request-details";
import { manageOperatorCustomerRequest } from "@/app/actions/request-management";
import { AdminAlert, AdminBadge, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminPagination, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { AdminBulkReplySubmit, AdminQuickReplies, AdminReplyDraftGuard, AdminSearchForm } from "./operator-service-controls";
import { queueFilters, queueHref } from "@/lib/operator/task-queue.mjs";
import "./operator-customer-service.css";

type CustomerRequestRow = { id: string; cpf: string; customer_name: string; store_id: string | null; sale_id: string | null; kind: string; message: string; status: string; response: string | null; created_at: string; responded_at: string | null };

type CustomerRequestInbox = {
  items: CustomerRequestRow[];
  count: number;
  selected: CustomerRequestRow | null;
  contacts: { id: string; phone: string | null }[];
};
type InternalNote = { id: string; body: string; created_at: string; author_id: string };
type TeamOperator = { user_id: string; display_name: string | null };

const clock = () => Date.now();
const positivePage = (value?: string) => { const page = Number(value); return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1_000_000) : 1; };
const metricCount = z.int().nonnegative();
const inboxMetrics = z.object({
  days: z.array(z.object({ day: z.iso.date(), count: metricCount })).length(14),
  kinds: z.array(z.object({ kind: z.string(), count: metricCount })).min(4).max(5),
  responded_count: metricCount,
  average_response_ms: z.number().nonnegative().nullable(),
  rating_count: metricCount,
  average_rating: z.number().min(1).max(5).nullable(),
});
const KINDS:Record<string, string> = { renegociacao: "Renegociação", segunda_via: "Segunda via", atualizar_dados: "Atualizar dados", duvida: "Dúvida", outro: "Outro", mudar_vencimento: "Mudar vencimento", cancelamento: "Cancelamento", comprovante: "Comprovante", golpe: "Possível golpe", nao_reconheco: "Não reconhece a compra" };
const UPLOAD_FLAGS: Record<string, string> = { tipo: "Arquivo não aceito. Envie PDF, JPG ou PNG.", tamanho: "O arquivo passa de 10 MB.", erro: "Não foi possível enviar o arquivo. Tente de novo." };

/** Requests sent by customers from the customer app; the answer goes to them by WhatsApp/e-mail. */
export default async function CustomerRequestsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; respondido?: string; erro?: string; atualizado?: string; q?: string; pagina?: string; loja?: string; historico?: string; eventos?: string; pedido?: string; anexo?: string; lote?: string; falhas?: string; sem_aviso?: string; equipe?: string; nota?: string; ref?: string }> }) {
  const { client, membership } = await requireOperator();
  const canSeeCpf = operatorCan(membership.operator_role, "credit");
  const params = await searchParams;
  const filter = ["abertos", "respondidos", "encerrados", "todos", "nao-reconhece"].includes(params.filtro ?? "") ? params.filtro! : "abertos";
  const search = searchTerm(params);
  const documentSearchUnavailable = !canSeeCpf && Boolean(search.ref || documentTerm(search.term));
  const { term, ref } = documentSearchUnavailable ? { term: "", ref: "" } : search;
  const page = positivePage(params.pagina), pageSize = 50;
  const requestedId = typeof params.pedido === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.pedido)
    ? params.pedido : null;
  const storeId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.loja ?? "") ? params.loja! : "";
  const [{ data, error }, { data: replies }, { data: storeOptions, error: storesError }, metricsResult] = await Promise.all([
    client.rpc("operator_customer_request_inbox", {
      p_filter: filter, p_query: term, p_store_id: storeId || undefined, p_page: page, p_page_size: pageSize, p_request_id: requestedId || undefined,
    }),
    client.from("reply_templates").select("id, title, body").order("title").limit(200),
    loadOperatorStoreOptions(client),
    Promise.resolve().then(() => client.rpc("operator_customer_inbox_metrics")).catch(() => null),
  ]);
  const result = data as CustomerRequestInbox | null;
  const selected = result?.selected ?? null;
  const rows = caseFocusedItems(result?.items ?? [], selected) as CustomerRequestRow[];
  const { data: structuredRequests } = await selectByIds<{ request_id: string }>(client, "customer_renegotiation_requests", "request_id", rows.filter(row => row.kind === "renegociacao").map(row => row.id), "request_id");
  const structuredIds = new Set(structuredRequests.map(row => row.request_id));
  const listHref = (nextPage: number, nextFilter = filter) => {
    const search = new URLSearchParams({ filtro: nextFilter });
    if (ref) search.set("ref", ref); else if (term) search.set("q", term);
    if (storeId) search.set("loja", storeId);
    if (requestedId) search.set("pedido",requestedId);
    if (nextPage > 1) search.set("pagina", String(nextPage));
    return `/operador/atendimentos?${search}`;
  };
  const [{ data: stores }, { data: sales }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", rows.flatMap((row) => row.store_id ? [row.store_id] : [])),
    selectByIds<{ id: string; application_id: string }>(client, "sales", "id, application_id", rows.flatMap((row) => row.sale_id ? [row.sale_id] : [])),
  ]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const { data: attachments } = await selectByIds<{ id: string; request_id: string; mime_type: string; created_at: string; superseded_by: string | null; storage_removed_at: string | null }>(client, "customer_request_attachments", "id, request_id, mime_type, created_at, superseded_by, storage_removed_at", rows.map((row) => row.id), "request_id");
  attachments.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const historyId=params.historico??requestedId;
  const focusedHistory = rows.some(row => row.id === historyId) ? historyId! : null;
  const historyPage = positivePage(params.eventos);
  const historyBatches=[rows.slice(0,50),rows.slice(50)].filter(batch=>batch.length);
  const historyResults=await Promise.all(historyBatches.map(batch=>client.rpc("customer_request_history_pages",{p_request_ids:batch.map(row=>row.id),p_focus:focusedHistory,p_page:historyPage})));
  const historyError=historyResults.some(result=>result.error);
  const history = Object.assign({},...historyResults.map(result=>result.data??{})) as Record<string, { items: RequestEvent[]; count: number }>;
  const appOfSale = new Map(sales.map((row) => [row.id, row.application_id]));
  const now = clock();
  const [{ count: openCount, error: openError }, { count: lateCount, error: lateError }] = await Promise.all([
    client.from("customer_requests").select("id", { count: "exact", head: true }).eq("status", "open"),
    client.from("customer_requests").select("id", { count: "exact", head: true }).eq("status", "open").lt("created_at", new Date(now - 86_400_000).toISOString()),
  ]);
  const { data: metrics } = inboxMetrics.safeParse(metricsResult?.error ? null : metricsResult?.data);
  const dayMax = Math.max(1, ...(metrics?.days ?? []).map((day) => day.count));
  const kindMax = Math.max(1, ...(metrics?.kinds ?? []).map((kind) => kind.count));
  const avgStars = metrics?.average_rating ?? null;
  const avgMinutes = metrics?.average_response_ms == null ? null : metrics.average_response_ms / 60_000;
  const avgLabel = avgMinutes === null ? "—" : avgMinutes < 60 ? `${Math.round(avgMinutes)} min` : avgMinutes < 1440 ? `${Math.round(avgMinutes / 60)} h` : `${Math.round(avgMinutes / 1440)} d`;
  const shown = (value: number | null | undefined, failed: unknown) => failed || value == null ? "—" : value;
  const active = (selected && rows.find((row) => row.id === selected.id)) ?? rows[0] ?? null;
  // Team data lives in columns of a newer migration: each read fails alone and its block shows "—" or hides.
  const [teamRes, operatorRes, noteRes] = await Promise.all([
    rows.length ? client.from("customer_requests").select("id, assignee_id").in("id", rows.map((row) => row.id)) : null,
    client.from("user_memberships").select("user_id, display_name").eq("role", "operator").eq("active", true).limit(100),
    active ? client.from("operator_internal_notes").select("id, body, created_at, author_id").eq("entity", "customer_request").eq("entity_id", active.id).order("created_at") : null,
  ]);
  const assigneeOf = new Map((teamRes?.data ?? []).map((row: { id: string; assignee_id: string | null }) => [row.id, row.assignee_id]));
  const operators = (operatorRes.data ?? []) as TeamOperator[];
  const authors = new Map(operators.map((item) => [item.user_id, item.display_name || "Operador"]));
  const contactRows = result?.contacts ?? [];
  const financialFile = contactRows[0] ? `/operador/cpf/r/${contactRows[0].id}` : null;
  const openHref = (id: string) => { const search = new URLSearchParams(listHref(page).split("?")[1]); search.set("pedido", id); return `/operador/atendimentos?${search}#detalhe`; };
  const statusLabel = (status: string) => status === "open" ? "Aguardando" : status === "answered" ? "Respondido" : status === "cancelled" ? "Cancelado" : "Encerrado";
  const canReplyInBulk = rows.some((row) => row.status === "open") && (replies ?? []).length > 0;
  const returnQuery = listHref(page).split("?")[1] ?? "";
  const taskHref = (id: string, create = false) => {
    const href = queueHref(queueFilters({ protocolo_tipo: "atendimento", protocolo: id, escopo: "participating" }));
    return create ? `${href}&nova=1#nova-tarefa` : `${href}#tarefas-protocolo`;
  };
  const historyLabels: Record<string, string> = { message: "Mensagem do cliente", answer: "Resposta da equipe", closed: "Atendimento encerrado", reopened: "Atendimento reaberto", cancelled: "Pedido cancelado" };
  const detail = (row: CustomerRequestRow) => {
    const rowAttachments = attachments.filter((file) => file.request_id === row.id);
    const events = [...(history[row.id]?.items ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    const rowContact = contactRows.map((item) => contactLinks(item.phone, row.customer_name)).find(Boolean);
    const isOpen = row.status === "open" || row.status === "answered";
    const back = listHref(page).split("?")[1] ?? "";
    const sla = row.status === "open" ? slaStatus(row.created_at, now) : null;
    const uploadParams = new URLSearchParams({ request_id: row.id });
    if (back) uploadParams.set("retorno", back);
    return <AdminPanel key={row.id} className={`a2-service-detail${row.kind === "nao_reconheco" ? " is-urgent" : ""}`}>
      <div className="a2-service-detail-heading"><div><p className="a2-eyebrow">{KINDS[row.kind] ?? row.kind}</p><h2>{row.customer_name}</h2><p>CPF {canSeeCpf ? formatCpf(row.cpf) : maskCpfLastTwo(row.cpf)} · recebido {formatDateTime(row.created_at)}{row.store_id ? ` · ${storeName.get(row.store_id) ?? ""}` : ""}</p><small>Protocolo #{row.id.toUpperCase()}{row.responded_at ? ` · respondido ${formatDateTime(row.responded_at)}` : ""}</small></div><div className="a2-service-state">{sla && <AdminBadge tone={sla.late ? "danger" : "warning"}>Prazo: {sla.text}</AdminBadge>}{row.kind === "nao_reconheco" && <AdminBadge tone="danger">Compra não reconhecida</AdminBadge>}<AdminBadge tone={row.status === "open" ? "warning" : row.status === "answered" ? "success" : "neutral"}>{statusLabel(row.status)}</AdminBadge></div></div>
      <nav className="a2-service-related" aria-label="Ações relacionadas">{canSeeCpf ? <Link className="a2-button is-secondary" href={cpfHref(row.cpf)}>Ficha do cliente</Link> : financialFile && <Link className="a2-button is-secondary" href={financialFile}>Ficha do cliente</Link>}{row.sale_id && appOfSale.get(row.sale_id) && <Link className="a2-button is-secondary" href={`/operador/solicitacoes/${appOfSale.get(row.sale_id)}`}>Abrir venda</Link>}{structuredIds.has(row.id) && <Link className="a2-button is-primary" href={`/operador/renegociacoes/${row.id}`}>Analisar renegociação</Link>}<Link className="a2-button is-secondary" href={taskHref(row.id, true)}>Criar pendência</Link><Link className="a2-button is-secondary" href={taskHref(row.id)}>Ver pendências</Link></nav>
      <div className="a2-service-contact"><div><h3>Contato</h3>{rowContact ? <><a className="a2-button is-secondary" href={rowContact.wa} target="_blank" rel="noreferrer">WhatsApp</a> <a className="a2-button is-secondary" href={rowContact.tel}>Ligar</a></> : <p>Telefone não disponível.</p>}</div>
        <form action={updateCustomerRequest} className="a2-service-assignment"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="voltar" value={back} /><label className="a2-field">Responsável<select className="a2-select" name="assignee" defaultValue={teamRes?.error || !teamRes ? "__unavailable" : assigneeOf.get(row.id) ?? ""} disabled={Boolean(teamRes?.error || !teamRes)}><option value="">Sem responsável</option>{teamRes?.error || !teamRes ? <option value="__unavailable">Indisponível</option> : operators.map((item) => <option key={item.user_id} value={item.user_id}>{item.display_name || "Operador"}</option>)}</select></label><label className="a2-field">Tipo do pedido<select className="a2-select" name="kind" defaultValue={row.kind}>{Object.entries(KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><div><AdminSubmit className="is-secondary">Salvar</AdminSubmit> <AdminSubmit className="is-primary" name="mine" value="1">Pegar para mim</AdminSubmit></div></form>
      </div>
      <div className="a2-service-thread"><article><small>{row.customer_name} · {formatDateTime(row.created_at)}</small><p>{row.message}</p></article>{row.response && <article className="is-team"><small>CredCompras · {formatDateTime(row.responded_at!)}</small><p>{row.response}</p></article>}</div>
      {rowAttachments.length > 0 && <section className="a2-service-files"><h3>Anexos</h3>{rowAttachments.map((file, index) => <div key={file.id}>{file.storage_removed_at ? <span>Arquivo removido pela política de retenção em {formatDateTime(file.storage_removed_at)}</span> : <a className="a2-button is-secondary" href={`/api/operador/anexo/${file.id}`} target="_blank" rel="noreferrer">{file.mime_type === "application/pdf" ? "PDF" : "Foto"} {index + 1} · {file.superseded_by ? "versão anterior" : "atual"}</a>} <small>Enviado em {formatDateTime(file.created_at)}</small></div>)}</section>}
      {isOpen && <form action={`/api/operador/atendimentos/anexo?${uploadParams}`} method="post" encType="multipart/form-data" className="a2-service-upload"><input type="hidden" name="request_id" value={row.id} /><label className="a2-field">Anexar arquivo à resposta (visível no app)<input name="file" type="file" required accept="application/pdf,image/png,image/jpeg" /></label><small>PDF, JPG ou PNG, até 10 MB.</small><AdminSubmit className="is-secondary" pendingLabel="Enviando…">Enviar arquivo</AdminSubmit></form>}
      {isOpen && <form action={answerCustomerRequest} className="a2-service-reply"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="voltar" value={back} /><div className="a2-field"><label htmlFor={`resp-${row.id}`}>Resposta para {row.customer_name}</label><AdminQuickReplies target={`resp-${row.id}`} replies={replies ?? []} vars={{ nome: row.customer_name, loja: row.store_id ? storeName.get(row.store_id) : undefined }} /><textarea id={`resp-${row.id}`} name="response" rows={4} required minLength={2} maxLength={2000} placeholder="A resposta chega ao cliente pelo app e por WhatsApp ou e-mail." /></div><div><AdminSubmit className="is-primary" pendingLabel="Respondendo…">Responder</AdminSubmit> <AdminSubmit className="is-secondary" name="close" value="1" pendingLabel="Respondendo…">Responder e encerrar</AdminSubmit></div></form>}
      <AdminPanel title="Notas internas" description="Visíveis apenas para a equipe CredCompras." className="a2-service-notes">{noteRes?.error || !noteRes ? <p>Notas indisponíveis no momento.</p> : <>{((noteRes.data ?? []) as InternalNote[]).map((note) => <article key={note.id}><small>{authors.get(note.author_id) ?? "Equipe"} · {formatDateTime(note.created_at)}</small><p>{note.body}</p></article>)}<form action={addInternalNote}><input type="hidden" name="entity" value="customer_request" /><input type="hidden" name="entity_id" value={row.id} /><input type="hidden" name="voltar" value={back} /><label className="a2-field">Nova nota interna<textarea name="body" rows={3} required maxLength={2000} /></label><AdminSubmit className="is-secondary" pendingLabel="Salvando…">Salvar nota</AdminSubmit></form></>}</AdminPanel>
      {(history[row.id]?.count ?? 0) > 0 && <details className="a2-service-history" open={focusedHistory === row.id || undefined}><summary>Histórico · {history[row.id]?.count} eventos</summary><AdminPagination page={focusedHistory === row.id ? historyPage : 1} count={history[row.id]?.count ?? 0} pageSize={20} href={(eventPage) => `${listHref(page)}&historico=${row.id}&eventos=${eventPage}#detalhe`} label={`Histórico de ${row.customer_name}`} /><ol>{events.map((event) => <li key={event.id}><strong>{historyLabels[event.event_type] ?? "Atualização"}</strong><small>{event.actor_kind === "customer" ? "Cliente" : event.actor_kind === "operator" ? "CredCompras" : "Sistema"} · {formatDateTime(event.created_at)}</small>{event.body && <p>{event.body}</p>}</li>)}</ol></details>}
      <details className="a2-service-manage"><summary>{row.status === "closed" || row.status === "cancelled" ? "Reabrir atendimento" : "Encerrar atendimento"}</summary><form action={manageOperatorCustomerRequest}><input type="hidden" name="id" value={row.id} /><input type="hidden" name="operation" value={row.status === "closed" || row.status === "cancelled" ? "reopen" : "close"} /><input type="hidden" name="voltar" value={back} /><label className="a2-field">Motivo (registrado no histórico)<textarea name="reason" minLength={3} maxLength={300} required /></label><label className="a2-service-confirm"><input type="checkbox" required /> Confirmo a alteração da situação; mensagens e anexos serão preservados.</label><AdminSubmit className="is-secondary">Confirmar alteração</AdminSubmit></form></details>
    </AdminPanel>;
  };
  return <AdminScreen>
    <AdminHeading eyebrow="Relacionamento com clientes" title="Atendimento" description="Responda pedidos recebidos pelo app, acompanhe prazos e registre o histórico." actions={<Link className="a2-button is-secondary" href="/operador/respostas">Gerenciar respostas prontas</Link>} />
    <AdminMetrics><AdminMetric label="Aguardando resposta" value={shown(openCount, openError)} /><AdminMetric label="Abertos há mais de 24 h" value={shown(lateCount, lateError)} /><AdminMetric label="Tempo médio · 30 dias" value={avgLabel} /><AdminMetric label="Respondidos · 30 dias" value={metrics?.responded_count ?? "—"} /><AdminMetric label="Avaliação · 30 dias" value={avgStars === null ? "—" : `${avgStars.toFixed(1).replace(".", ",")} / 5`} hint={`${metrics?.rating_count ?? "—"} avaliações`} /></AdminMetrics>
    <div className="a2-service-alerts">{documentSearchUnavailable && <AdminAlert>Busque por nome, loja ou protocolo.</AdminAlert>}{params.respondido && <AdminAlert tone="success">{params.respondido === "app" ? "Resposta salva no app; o aviso externo não foi enviado." : "Resposta enviada ao cliente."}</AdminAlert>}{params.lote && <AdminAlert tone="success">{params.lote} respostas salvas no app{Number(params.sem_aviso) > 0 ? `; ${params.sem_aviso} sem aviso externo` : ""}{Number(params.falhas) > 0 ? `; ${params.falhas} não puderam ser respondidas` : ""}.</AdminAlert>}{params.equipe && <AdminAlert tone="success">Responsável e tipo atualizados.</AdminAlert>}{params.nota === "1" && <AdminAlert tone="success">Nota interna salva.</AdminAlert>}{params.nota === "erro" && <AdminAlert tone="danger">Não foi possível salvar a nota.</AdminAlert>}{params.anexo === "1" ? <AdminAlert tone="success">Arquivo enviado. O cliente pode ver o anexo no app.</AdminAlert> : params.anexo && <AdminAlert tone="danger">{UPLOAD_FLAGS[params.anexo] ?? UPLOAD_FLAGS.erro}</AdminAlert>}{params.atualizado && <AdminAlert tone="success">Situação atualizada e motivo registrado no histórico.</AdminAlert>}{historyError && <AdminAlert tone="warning">Não foi possível carregar todo o histórico.</AdminAlert>}{params.erro && <AdminAlert tone="danger">{params.erro === "lote_limite" ? `Marque no máximo ${BULK_REPLY_LIMIT} pedidos por vez.` : params.erro === "lote" ? "Escolha pedidos abertos e uma resposta pronta sem campos pendentes." : params.erro === "salvar" ? "Não foi possível salvar. Atualize a página e tente novamente." : "Escreva uma resposta de 2 a 2000 caracteres."}</AdminAlert>}{requestedId && !selected && <AdminAlert tone="warning">Não foi possível abrir o atendimento selecionado.</AdminAlert>}{error && <AdminAlert tone="danger">Não foi possível carregar os pedidos.</AdminAlert>}{storesError && <AdminAlert tone="warning">Não foi possível carregar as lojas.</AdminAlert>}{!metrics && <AdminAlert tone="warning">Indicadores temporariamente indisponíveis.</AdminAlert>}</div>
    <div className="a2-service-workspace"><AdminPanel title="Pedidos" description={`${result?.count ?? 0} no filtro`} className="a2-service-list card">
      <AdminSearchForm to="/operador/atendimentos" className="a2-service-search"><input type="hidden" name="filtro" value={filter} /><label className="a2-field">Buscar<input name="q" maxLength={100} defaultValue={term} placeholder={canSeeCpf ? "Nome, CPF ou protocolo" : "Nome ou protocolo"} /></label><label className="a2-field">Loja<select className="a2-select" name="loja" defaultValue={storeId}><option value="">Todas</option>{(storeOptions ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label><AdminSubmit className="is-secondary">Buscar</AdminSubmit></AdminSearchForm>
      <nav className="a2-service-tabs" aria-label="Filtrar por situação">{[["abertos", "Aguardando"], ["respondidos", "Respondidos"], ["encerrados", "Encerrados"], ["nao-reconhece", "Não reconhece"], ["todos", "Todos"]].map(([value, label]) => <Link key={value} href={listHref(1, value)} aria-current={filter === value ? "page" : undefined}>{label}</Link>)}</nav>
      {canReplyInBulk && <form id="bulk-reply" action={answerSelectedRequests} className="a2-service-bulk"><input type="hidden" name="voltar" value={returnQuery} /><label className="a2-field">Resposta para os pedidos selecionados<select className="a2-select" name="template" required defaultValue=""><option value="" disabled>Escolher resposta pronta</option>{(replies ?? []).map((reply) => <option key={reply.id} value={reply.id}>{reply.title}</option>)}</select></label><AdminBulkReplySubmit formId="bulk-reply" /></form>}
      {!error && rows.length === 0 ? <div className="a2-empty"><strong>{filter === "abertos" ? "Nenhum pedido aguardando" : "Nenhum pedido encontrado"}</strong><p>Pedidos enviados pelo app aparecerão aqui.</p></div> : <ul className="a2-service-items">{rows.map((row) => { const sla = row.status === "open" ? slaStatus(row.created_at, now) : null; return <li key={row.id}><div>{canReplyInBulk && row.status === "open" && <label className="screen-reader-only">Selecionar pedido de {row.customer_name}<input type="checkbox" form="bulk-reply" name="ids" value={row.id} /></label>}<Link href={openHref(row.id)} aria-current={active?.id === row.id ? "true" : undefined} className={active?.id === row.id ? "is-active" : ""}><span className="a2-service-avatar" aria-hidden="true">{row.customer_name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?"}</span><span><strong>{row.customer_name}</strong><small>{KINDS[row.kind] ?? row.kind}{row.store_id ? ` · ${storeName.get(row.store_id) ?? ""}` : ""}</small><span>{row.message}</span></span><span><time>{waitLabel(row.created_at)}</time><AdminBadge tone={row.status === "open" ? "warning" : row.status === "answered" ? "success" : "neutral"}>{statusLabel(row.status)}</AdminBadge>{sla && <small>{sla.text}</small>}</span></Link></div></li>; })}</ul>}
      {!error && <AdminPagination page={page} count={result?.count ?? 0} pageSize={pageSize} href={listHref} label="Páginas de atendimentos" />}
    </AdminPanel><div className="a2-service-detail-column"><AdminReplyDraftGuard />{active ? detail(active) : <AdminPanel title="Selecione um pedido"><p>As mensagens, anexos, histórico e ações aparecem aqui.</p></AdminPanel>}</div></div>
    <details className="a2-service-insights"><summary>Indicadores detalhados e respostas prontas</summary><div className="a2-service-insight-grid"><AdminPanel title="Respostas prontas" description="Aparecem também no campo de resposta.">{(replies ?? []).length === 0 ? <p>Nenhuma resposta pronta cadastrada.</p> : (replies ?? []).slice(0, 3).map((reply) => <article key={reply.id}><strong>{reply.title}</strong><p>{reply.body.length > 90 ? `${reply.body.slice(0, 90)}…` : reply.body}</p></article>)}<Link className="a2-button is-secondary" href="/operador/respostas">Gerenciar respostas</Link></AdminPanel>{metrics && <><AdminPanel title="Pedidos por dia · 14 dias"><ol className="a2-service-days" aria-label="Pedidos por dia nos últimos 14 dias">{metrics.days.map(({ day, count }) => <li key={day} title={`${count} pedido(s)`}><i style={{ height: 4 + Math.round(count / dayMax * 64) }} /><span>{day.slice(8)}</span><small>{count}</small></li>)}</ol></AdminPanel><AdminPanel title="Tipos de pedido · 30 dias"><ul className="a2-service-kinds">{metrics.kinds.map(({ kind, count }) => <li key={kind}><span>{KINDS[kind] ?? kind}</span><i><b style={{ width: `${Math.round(count / kindMax * 100)}%` }} /></i><strong>{count}</strong></li>)}</ul></AdminPanel></>}</div></details>
  </AdminScreen>;
}
