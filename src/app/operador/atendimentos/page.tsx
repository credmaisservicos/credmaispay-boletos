import { cpfHref, searchTerm } from "@/lib/security/document-ref.mjs";
import { SearchForm } from "@/components/search-form";
import { ProtocolTaskLinks } from "@/components/operator/protocol-task-links";
import { caseFocusedItems } from "@/lib/case-followup.mjs";
import Link from "next/link";
import { ReplyDraftGuard } from "@/components/operator/reply-draft-guard";
import { BulkReplySubmit } from "@/components/operator/bulk-reply-submit";
import { BULK_REPLY_LIMIT } from "@/lib/operator/bulk-reply";
import { ArrowUpRight, Headset } from "lucide-react";
import { answerCustomerRequest, answerSelectedRequests, updateCustomerRequest } from "@/app/actions/customer-requests";
import { AttachmentUpload, InternalNotes, TeamAssign, UPLOAD_FLAGS, type InternalNote, type TeamOperator } from "@/components/operator/service-panels";
import { averageStars, contactLinks, slaStatus } from "@/lib/operator/service-rules.mjs";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { formatCpf, formatDateTime, waitLabel } from "@/lib/ui/labels";
import { QuickReplies } from "@/components/operator/quick-replies";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { CustomerRequestHistory } from "@/components/customer-request-history";
import { PendingSubmit } from "@/components/pending-submit";
import type { RequestEvent } from "@/lib/customer/request-details";
import { manageOperatorCustomerRequest } from "@/app/actions/request-management";
import { ListPagination, positivePage } from "@/components/list-pagination";
import "./service.css";

type CustomerRequestRow = { id: string; cpf: string; customer_name: string; store_id: string | null; sale_id: string | null; kind: string; message: string; status: string; response: string | null; created_at: string; responded_at: string | null };

const clock = () => Date.now();
const KINDS:Record<string, string> = { renegociacao: "Renegociação", segunda_via: "Segunda via", atualizar_dados: "Atualizar dados", duvida: "Dúvida", outro: "Outro", mudar_vencimento: "Mudar vencimento", cancelamento: "Cancelamento", comprovante: "Comprovante", golpe: "Possível golpe", nao_reconheco: "Não reconhece a compra" };

/** Requests sent by customers from the customer app; the answer goes to them by WhatsApp/e-mail. */
export default async function CustomerRequestsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; respondido?: string; erro?: string; atualizado?: string; q?: string; pagina?: string; loja?: string; historico?: string; eventos?: string; pedido?: string; anexo?: string; lote?: string; falhas?: string; sem_aviso?: string; equipe?: string; nota?: string; ref?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const filter = ["abertos", "respondidos", "encerrados", "todos", "nao-reconhece"].includes(params.filtro ?? "") ? params.filtro! : "abertos";
  const { term, ref } = searchTerm(params), page = positivePage(params.pagina), pageSize = 50;
  const storeId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.loja ?? "") ? params.loja! : "";
  const [{ data, error }, { data: replies }, { data: storeOptions, error: storesError }] = await Promise.all([
    client.rpc("customer_request_inbox_page", { p_filter: filter, p_query: term, p_store_id: storeId || null, p_page: page, p_page_size: pageSize }),
    client.from("reply_templates").select("id, title, body").order("title").limit(200),
    loadOperatorStoreOptions(client),
  ]);
  const requestedId=typeof params.pedido==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.pedido)?params.pedido:null;
  const selectedResult=requestedId?await client.from("customer_requests").select("id,cpf,customer_name,store_id,sale_id,kind,message,status,response,created_at,responded_at").eq("id",requestedId).maybeSingle():null;
  const selected=selectedResult?.data as CustomerRequestRow|null;
  const result = data as { items: CustomerRequestRow[]; count: number } | null;
  const rows = caseFocusedItems(result?.items??[],selected) as CustomerRequestRow[];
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
  // The charts cover every request created in the last 30 days.
  const now = clock(), dayMs = 864e5;
  const since = new Date(now - 30 * dayMs).toISOString();
  const [{ count: openCount, error: openError }, { count: lateCount, error: lateError }, { data: recent, error: recentError }] = await Promise.all([
    client.from("customer_requests").select("id", { count: "exact", head: true }).eq("status", "open"),
    client.from("customer_requests").select("id", { count: "exact", head: true }).eq("status", "open").lt("created_at", new Date(now - dayMs).toISOString()),
    selectAllPages<{ kind: string; created_at: string; responded_at: string | null; feedback: number | null }>((from, to) =>
      client.from("customer_requests").select("kind, created_at, responded_at, feedback").gte("created_at", since)
        .order("created_at", { ascending: false }).order("id").range(from, to), Infinity),
  ]);
  const recentRows = recentError ? [] : recent;
  const rated = recentRows.flatMap((row) => row.feedback == null ? [] : [Number(row.feedback)]), avgStars = averageStars(rated);
  const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format;
  const perDay = new Map<string, number>(), perKind = new Map<string, number>([["segunda_via", 0], ["renegociacao", 0], ["atualizar_dados", 0], ["duvida", 0]]);
  for (const row of recentRows) {
    const key = dayKey(Date.parse(row.created_at));
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
    perKind.set(row.kind, (perKind.get(row.kind) ?? 0) + 1);
  }
  const days = Array.from({ length: 14 }, (_, index) => { const key = dayKey(now - (13 - index) * dayMs); return { key, label: key.slice(8), count: perDay.get(key) ?? 0 }; });
  const dayMax = Math.max(1, ...days.map((day) => day.count));
  const kindBars = [...perKind].sort((a, b) => b[1] - a[1]).slice(0, 5), kindMax = Math.max(1, ...kindBars.map(([, count]) => count));
  const answered = recentRows.filter((row) => row.responded_at);
  const avgMinutes = answered.length ? answered.reduce((sum, row) => sum + Math.max(0, Date.parse(row.responded_at!) - Date.parse(row.created_at)), 0) / answered.length / 60000 : null;
  const avgLabel = avgMinutes === null ? "—" : avgMinutes < 60 ? `${Math.round(avgMinutes)} min` : avgMinutes < 1440 ? `${Math.round(avgMinutes / 60)} h` : `${Math.round(avgMinutes / 1440)} d`;
  const shown = (value: number | null | undefined, failed: unknown) => failed || value == null ? "—" : value;
  const active = (selected && rows.find((row) => row.id === selected.id)) ?? rows[0] ?? null;
  // Team data lives in columns of a newer migration: each read fails alone and its block shows "—" or hides.
  const [teamRes, operatorRes, noteRes, phoneRes] = await Promise.all([
    rows.length ? client.from("customer_requests").select("id, assignee_id").in("id", rows.map((row) => row.id)) : null,
    client.from("user_memberships").select("user_id, display_name").eq("role", "operator").eq("active", true).limit(100),
    active ? client.from("operator_internal_notes").select("id, body, created_at, author_id").eq("entity", "customer_request").eq("entity_id", active.id).order("created_at") : null,
    active ? client.from("customers").select("phone").eq("cpf", active.cpf).order("updated_at", { ascending: false }).limit(5) : null,
  ]);
  const assigneeOf = new Map((teamRes?.data ?? []).map((row: { id: string; assignee_id: string | null }) => [row.id, row.assignee_id]));
  const operators = (operatorRes.data ?? []) as TeamOperator[];
  const authors = new Map(operators.map((item) => [item.user_id, item.display_name || "Operador"]));
  const customerContact = (phoneRes?.data ?? []).map((row: { phone: string | null }) => contactLinks(row.phone, active?.customer_name ?? "")).find(Boolean) ?? null;
  const openHref = (id: string) => { const search = new URLSearchParams(listHref(page).split("?")[1]); search.set("pedido", id); return `/operador/atendimentos?${search}#detalhe`; };
  const statusLabel = (status: string) => status === "open" ? "Aguardando" : status === "answered" ? "Respondido" : status === "cancelled" ? "Cancelado" : "Encerrado";
  // key: the reply box, selects and notes are uncontrolled, so each request needs its own instance or A's draft would follow the click to B.
  const detail = (row: CustomerRequestRow) => <section key={row.id} id="detalhe" style={{ scrollMarginTop: 110 }} className={`detail-card desk-detail ${row.kind === "nao_reconheco" ? "action-card" : ""}`}>
    <div className="desk-detail-head">
      <div><p className="eyebrow">{KINDS[row.kind] ?? row.kind}</p><h2>{row.customer_name}</h2>
        <p className="text-muted">CPF {formatCpf(row.cpf)} · aberto {formatDateTime(row.created_at)}{row.store_id ? ` · ${storeName.get(row.store_id) ?? ""}` : ""}</p><p className="form-microcopy break-all">Protocolo #{row.id.toUpperCase()}{row.responded_at ? ` · última resposta ${formatDateTime(row.responded_at)}` : ""}</p></div>
      <span className="inline-actions !gap-1">{row.status === "open" && (() => { const sla = slaStatus(row.created_at, now); return <span className={`svc-sla${sla.late ? " is-late" : ""}`}>Prazo: {sla.text}</span>; })()}{row.kind === "nao_reconheco" && <span className="status-pill status-declined">Não reconhece a compra</span>}<span className={`status-pill ${row.status === "open" ? "status-pending" : "status-approved"}`}>{statusLabel(row.status)}</span></span>
    </div>
    <div className="desk-shortcuts"><Link className="button-secondary" href={cpfHref(row.cpf)}>Ficha do cliente</Link>{row.sale_id && appOfSale.get(row.sale_id) && <Link className="button-secondary" href={`/operador/solicitacoes/${appOfSale.get(row.sale_id)}`}>Abrir a venda</Link>}{structuredIds.has(row.id) && <Link className="button-primary" href={`/operador/renegociacoes/${row.id}`}>Analisar proposta de renegociação</Link>}</div>
    <div className="svc-stack">
      <section className="svc-panel" aria-label="Falar com o cliente"><h3>Falar com o cliente</h3>
        {customerContact ? <div className="svc-row"><a className="button-secondary" href={customerContact.wa} target="_blank" rel="noreferrer">WhatsApp</a><a className="button-secondary" href={customerContact.tel}>Ligar</a></div> : <p className="form-microcopy">Telefone do cliente não disponível.</p>}</section>
      <TeamAssign action={updateCustomerRequest} legend="Equipe" hidden={{ id: row.id, voltar: listHref(page).split("?")[1] }} operators={operators} current={teamRes?.error || !teamRes ? undefined : assigneeOf.get(row.id) ?? null}>
        <label htmlFor={`kind-${row.id}`}>Tipo do pedido<select id={`kind-${row.id}`} name="kind" defaultValue={row.kind}>{Object.entries(KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      </TeamAssign>
    </div>
    <div className="desk-thread">
      <article className="desk-bubble is-customer"><small>{row.customer_name} · {formatDateTime(row.created_at)}</small><p>{row.message}</p></article>
      {row.response && <article className="desk-bubble is-team"><small>CredMaisPay · {formatDateTime(row.responded_at!)}</small><p>{row.response}</p></article>}
    </div>
    {attachments.filter((file) => file.request_id === row.id).length > 0 && <div className="request-attachments"><strong>Anexos e versões</strong>{attachments.filter((file) => file.request_id === row.id).map((file, index) => <article key={file.id}>{file.storage_removed_at ? <span className="status-explainer">Arquivo removido pela política de retenção em {formatDateTime(file.storage_removed_at)}</span> : <a className="button-secondary" href={`/api/operador/anexo/${file.id}`} target="_blank" rel="noreferrer">{file.mime_type === "application/pdf" ? "PDF" : "Foto"} {index + 1} · {file.superseded_by ? "Versão anterior" : "Atual"}</a>}<small className="block mt-2">Enviado em {formatDateTime(file.created_at)}</small></article>)}</div>}
    {(row.status === "open" || row.status === "answered") && <AttachmentUpload action="/api/operador/atendimentos/anexo" field="request_id" id={row.id} label="Anexar arquivo à resposta (o cliente vê no app)" />}
    {(row.status === "open" || row.status === "answered") && <form action={answerCustomerRequest} className="decision-form desk-reply">
      <input type="hidden" name="id" value={row.id} /><input type="hidden" name="voltar" value={listHref(page).split("?")[1]} />
      <div className="form-field"><label htmlFor={`resp-${row.id}`}>Resposta para {row.customer_name}</label><QuickReplies target={`resp-${row.id}`} replies={replies ?? []} vars={{ nome: row.customer_name, loja: row.store_id ? storeName.get(row.store_id) : undefined }} /><textarea id={`resp-${row.id}`} name="response" rows={4} required minLength={2} maxLength={2000} placeholder="Escreva a resposta. Ela chega ao cliente pelo app e por WhatsApp ou e-mail." /></div>
      <div className="inline-actions"><PendingSubmit className="button-primary" pendingLabel="Respondendo…">Responder</PendingSubmit><PendingSubmit className="button-secondary" name="close" value="1" pendingLabel="Respondendo…">Responder e encerrar</PendingSubmit></div>
    </form>}
    <InternalNotes entity="customer_request" entityId={row.id} notes={noteRes?.error || !noteRes ? null : (noteRes.data ?? []) as InternalNote[]} authors={authors} hidden={{ voltar: listHref(page).split("?")[1] }} />
    <CustomerRequestHistory events={history[row.id]?.items ?? []} total={history[row.id]?.count ?? 0} open={focusedHistory === row.id}>
      <ListPagination page={focusedHistory === row.id ? historyPage : 1} count={history[row.id]?.count ?? 0} pageSize={20} href={eventPage => `${listHref(page)}&historico=${row.id}&eventos=${eventPage}#detalhe`} label={`Histórico do pedido de ${row.customer_name}`} olderLabel="Mais antigas" newerLabel="Mais recentes" />
    </CustomerRequestHistory>
    <div className="desk-detail-foot"><ProtocolTaskLinks kind="atendimento" id={row.id}/>
      <ActionMenu title="Ações do atendimento"><ConfirmAction action={manageOperatorCustomerRequest} hidden={{ id: row.id, operation: row.status === "closed" || row.status === "cancelled" ? "reopen" : "close", voltar: listHref(page).split("?")[1] }} label={row.status === "closed" || row.status === "cancelled" ? "Reabrir atendimento" : "Encerrar sem nova resposta"} warning="As mensagens e os anexos serão preservados. O motivo ficará no histórico do atendimento." confirmLabel="Confirmo a alteração da situação"><label>Motivo<textarea name="reason" minLength={3} maxLength={300} required /></label></ConfirmAction></ActionMenu></div>
  </section>;
  const canReplyInBulk = rows.some((row) => row.status === "open") && (replies ?? []).length > 0;
  return <div className="page-content ob-page desk-page">
    <header className="ob-hello"><h1>Atendimento ao cliente</h1></header>
    {params.respondido && <div className="info-banner" role="status">{params.respondido === "app" ? "Resposta salva. Ela aparece no app do cliente, mas não foi possível avisar por WhatsApp ou e-mail." : "Resposta enviada ao cliente."}</div>}
    {params.lote && <div className="info-banner" role="status">{params.lote} resposta(s) salva(s) no app do cliente{Number(params.sem_aviso) > 0 ? `; em ${params.sem_aviso} o aviso por WhatsApp ou e-mail não foi enviado (a resposta já aparece no app; avise o cliente por outro canal)` : ""}{Number(params.falhas) > 0 ? `; ${params.falhas} não puderam ser respondidas (já respondidas, encerradas ou com dados da resposta pronta faltando)` : ""}.</div>}
    {params.equipe && <div className="info-banner" role="status">Responsável e tipo do pedido salvos.</div>}
    {params.nota === "1" && <div className="info-banner" role="status">Nota interna salva. Só a equipe vê.</div>}
    {params.nota === "erro" && <div className="form-error" role="alert">Não foi possível salvar a nota.</div>}
    {params.anexo === "1" ? <div className="info-banner" role="status">Arquivo enviado. O cliente o vê no app.</div> : params.anexo && <div className="form-error" role="alert">{UPLOAD_FLAGS[params.anexo] ?? UPLOAD_FLAGS.erro}</div>}
    {params.atualizado && <div className="info-banner" role="status">Situação do atendimento atualizada. O motivo foi registrado no histórico.</div>}
    {historyError && <ErrorNote retry>Não foi possível carregar o histórico completo das respostas.</ErrorNote>}
    {params.erro && <div className="form-error" role="alert">{params.erro === "lote_limite" ? `Marque no máximo ${BULK_REPLY_LIMIT} pedidos por vez. Nenhuma resposta foi enviada.` : params.erro === "lote" ? "Marque pedidos abertos e escolha uma resposta pronta sem campos pendentes (como {protocolo})." : params.erro === "salvar" ? "Não foi possível salvar. O pedido pode já ter sido encerrado ou a alteração não foi permitida; atualize a página." : "Escreva a resposta (2 a 2000 caracteres)."}</div>}
    {requestedId && (!selected || selectedResult?.error) && <ErrorNote>Não foi possível abrir o atendimento selecionado.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os pedidos.</ErrorNote>}
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    {Boolean(recentError) && <ErrorNote retry>Não foi possível carregar os números dos últimos 30 dias.</ErrorNote>}
      <section className="ob-card ob-split at-split" aria-label="Pedidos e resposta">
      <aside className="desk-list" aria-label="Pedidos">
        <SearchForm key={listHref(1)} to="/operador/atendimentos" className="ob-list-tools" role="search">
          <label className="ob-list-field ob-list-search" htmlFor="request-search">Buscar atendimento
            <input id="request-search" name="q" type="search" maxLength={100} defaultValue={term} placeholder="Nome, CPF, loja ou protocolo" />
          </label>
          <label className="ob-list-field" htmlFor="request-state">Situação
            <select id="request-state" name="filtro" defaultValue={filter}>
              <option value="abertos">Aguardando</option><option value="respondidos">Respondidos</option><option value="encerrados">Encerrados</option><option value="nao-reconhece">Não reconhece</option><option value="todos">Todos</option>
            </select>
          </label>
          <label className="ob-list-field" htmlFor="request-store">Loja
            <select id="request-store" name="loja" defaultValue={storeId}><option value="">Todas as lojas</option>{(storeOptions ?? []).map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
          </label>
          <button className="ob-btn is-dark" type="submit">Aplicar</button>
        </SearchForm>
        {canReplyInBulk && <form id="bulk-reply" action={answerSelectedRequests} className="svc-bulk">
          <input type="hidden" name="voltar" value={listHref(page).split("?")[1]} />
          <label className="screen-reader-only" htmlFor="bulk-template">Resposta pronta para os pedidos marcados</label>
          <select id="bulk-template" name="template" required defaultValue=""><option value="" disabled>Resposta pronta para vários…</option>{(replies ?? []).map((reply) => <option key={reply.id} value={reply.id}>{reply.title}</option>)}</select>
          <BulkReplySubmit formId="bulk-reply" />
          <small className="form-microcopy">Marque pedidos abertos na lista. Cada cliente recebe a resposta com o próprio nome.</small>
        </form>}
        {result && !error && <p className="desk-count">{result.count} {result.count === 1 ? "pedido" : "pedidos"} no filtro</p>}
        {!error && rows.length === 0 ? <div className="ob-ghost"><span><strong>{filter === "abertos" ? "Ninguém esperando resposta" : "Nenhum pedido neste filtro"}</strong><br />Quando um cliente pedir ajuda pelo app, o pedido aparece aqui, por ordem de chegada.</span></div>
          : <ul className="desk-items">{rows.map((row) => <li key={row.id}><div className="svc-pick">{canReplyInBulk && row.status === "open" ? <label><span className="screen-reader-only">Selecionar o pedido de {row.customer_name}</span><input type="checkbox" form="bulk-reply" name="ids" value={row.id} /></label> : null}<Link href={openHref(row.id)} aria-current={active?.id === row.id ? "true" : undefined} className={`desk-item is-${row.status}${row.kind === "nao_reconheco" ? " is-alert" : ""}`}>
            <span className="desk-avatar" aria-hidden="true">{row.customer_name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?"}</span>
            <span className="desk-item-copy"><strong>{row.customer_name}</strong><small>{KINDS[row.kind] ?? row.kind}{row.store_id ? ` · ${storeName.get(row.store_id) ?? ""}` : ""}</small><em>{row.message}</em></span>
            <span className="desk-item-meta"><time dateTime={row.created_at}>{waitLabel(row.created_at)}</time><i>{statusLabel(row.status)}</i>{row.status === "open" && (() => { const sla = slaStatus(row.created_at, now); return <i className={`svc-sla${sla.late ? " is-late" : ""}`}>{sla.text}</i>; })()}</span>
          </Link></div></li>)}</ul>}
        {!error && <ListPagination page={page} count={result?.count ?? 0} pageSize={pageSize} href={listHref} label="Páginas de atendimento ao cliente" />}
      </aside>
      <div className="desk-main"><ReplyDraftGuard />{active ? detail(active) : <div className="ob-pane-empty"><Headset size={30} aria-hidden="true" /><h2>Escolha um pedido</h2><p className="ob-quiet">O pedido mostra a mensagem do cliente, os anexos, o histórico e o campo de resposta.</p></div>}</div>
      </section>
    <details className="ob-card ob-fold">
      <summary>Indicadores e respostas prontas</summary>
    <div className="ob-grid at-grid">
      <article className="ob-card at-open"><span className="ob-label">Abertos</span><div className="ob-kpi"><div><span className="ob-big">{shown(openCount, openError)}</span><small>aguardando resposta</small></div></div></article>
      <article className="ob-card at-late"><span className="ob-label">Sem resposta há +24 h</span><div className="ob-kpi"><div><span className="ob-big">{shown(lateCount, lateError)}</span><small>entre os abertos</small></div></div></article>
      <article className="ob-card at-avg"><span className="ob-label">Tempo médio de resposta</span><div className="ob-kpi"><div><span className="ob-big">{recentError ? "—" : avgLabel}</span><small>últimos 30 dias</small></div></div></article>
      <article className="ob-card at-done"><span className="ob-label">Respondidos</span><div className="ob-kpi"><div><span className="ob-big">{recentError ? "—" : answered.length}</span><small>últimos 30 dias</small></div></div></article>
      <article className="ob-card at-rate"><span className="ob-label">Avaliação dos clientes</span><div className="ob-kpi"><div><span className="ob-big">{recentError || avgStars === null ? "—" : avgStars.toFixed(1).replace(".", ",")}</span><small>{recentError ? "—" : rated.length} avaliação(ões) em 30 dias · nota de 1 a 5</small></div></div></article>
      <article className="ob-card at-tpl"><div className="ob-head"><h2>Respostas prontas</h2><Link className="ob-arrow" href="/operador/respostas" aria-label="Gerenciar respostas prontas"><ArrowUpRight size={16} aria-hidden="true" /></Link></div>
        {(replies ?? []).length === 0 ? <div className="ob-ghost">Nenhuma resposta pronta cadastrada. Elas aparecem aqui e no campo de resposta.</div> : (replies ?? []).slice(0, 3).map((reply) => <div key={reply.id} className="ob-tpl"><strong>{reply.title}</strong><span>{reply.body.length > 90 ? `${reply.body.slice(0, 90)}…` : reply.body}</span></div>)}
        <Link className="ob-btn" href="/operador/respostas">Gerenciar respostas</Link></article>
      {!recentError && <><details className="ob-card at-days"><summary className="disclosure-button">Pedidos por dia · 14 dias</summary>
        <ol className="ob-hist" aria-label="Pedidos por dia nos últimos 14 dias">{days.map((day, index) => <li key={day.key} className={index === 13 ? "is-current" : day.count ? "is-on" : ""} title={`${day.count} pedido(s)`}><i style={{ height: 4 + Math.round(day.count / dayMax * 64) }} />{day.label}<span className="screen-reader-only"> {day.count} pedido(s)</span></li>)}</ol></details>
      <details className="ob-card at-kinds"><summary className="disclosure-button">Tipos mais pedidos · 30 dias</summary>
        <ul className="ob-bars">{kindBars.map(([kind, count]) => <li key={kind}><div><span>{KINDS[kind] ?? kind}</span><span className="ob-track"><i style={{ width: `${Math.round(count / kindMax * 100)}%` }} /></span><b>{count}</b></div></li>)}</ul></details></>}
    </div>
    </details>
  </div>;
}
