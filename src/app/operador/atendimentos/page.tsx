import { ProtocolTaskLinks } from "@/components/operator/protocol-task-links";
import { caseFocusedItems } from "@/lib/case-followup.mjs";
import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { Headset } from "lucide-react";
import { answerCustomerRequest } from "@/app/actions/customer-requests";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { formatCpf, formatDateTime, waitLabel } from "@/lib/ui/labels";
import { QuickReplies } from "@/components/operator/quick-replies";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { CustomerRequestHistory } from "@/components/customer-request-history";
import { PendingSubmit } from "@/components/pending-submit";
import type { RequestEvent } from "@/lib/customer/request-details";
import { manageOperatorCustomerRequest } from "@/app/actions/request-management";
import { ListPagination, positivePage } from "@/components/list-pagination";

type CustomerRequestRow = { id: string; cpf: string; customer_name: string; store_id: string | null; sale_id: string | null; kind: string; message: string; status: string; response: string | null; created_at: string; responded_at: string | null };

const KINDS: Record<string, string> = { renegociacao: "Renegociação", segunda_via: "Segunda via", atualizar_dados: "Atualizar dados", duvida: "Dúvida", outro: "Outro", mudar_vencimento: "Mudar vencimento", cancelamento: "Cancelamento", comprovante: "Comprovante", golpe: "Possível golpe", nao_reconheco: "Não reconhece a compra" };

/** Requests sent by customers from the customer app; the answer goes to them by WhatsApp/e-mail. */
export default async function CustomerRequestsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; respondido?: string; erro?: string; atualizado?: string; q?: string; pagina?: string; loja?: string; historico?: string; eventos?: string; pedido?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const filter = ["abertos", "respondidos", "encerrados", "todos", "nao-reconhece"].includes(params.filtro ?? "") ? params.filtro! : "abertos";
  const term = queryText(params.q), page = positivePage(params.pagina), pageSize = 50;
  const storeId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.loja ?? "") ? params.loja! : "";
  const [{ data, error }, { data: replies }, { data: storeOptions }] = await Promise.all([
    client.rpc("customer_request_inbox_page", { p_filter: filter, p_query: term, p_store_id: storeId || null, p_page: page, p_page_size: pageSize }),
    client.from("reply_templates").select("id, title, body").order("title").limit(200),
    client.from("stores").select("id, name").order("name").limit(500),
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
    if (term) search.set("q", term);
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
  const active = (selected && rows.find((row) => row.id === selected.id)) ?? rows[0] ?? null;
  const openHref = (id: string) => { const search = new URLSearchParams(listHref(page).split("?")[1]); search.set("pedido", id); return `/operador/atendimentos?${search}#detalhe`; };
  const statusLabel = (status: string) => status === "open" ? "Aguardando" : status === "answered" ? "Respondido" : status === "cancelled" ? "Cancelado" : "Encerrado";
  const detail = (row: CustomerRequestRow) => <section id="detalhe" style={{ scrollMarginTop: 110 }} className={`detail-card desk-detail ${row.kind === "nao_reconheco" ? "action-card" : ""}`}>
    <div className="desk-detail-head">
      <div><p className="eyebrow">{KINDS[row.kind] ?? row.kind}</p><h2>{row.customer_name}</h2>
        <p className="text-muted">CPF {formatCpf(row.cpf)} · aberto {formatDateTime(row.created_at)}{row.store_id ? ` · ${storeName.get(row.store_id) ?? ""}` : ""}</p></div>
      <span className="inline-actions !gap-1">{row.kind === "nao_reconheco" && <span className="status-pill status-declined">Não reconhece a compra</span>}<span className={`status-pill ${row.status === "open" ? "status-pending" : "status-approved"}`}>{statusLabel(row.status)}</span></span>
    </div>
    <div className="desk-shortcuts"><Link className="button-secondary" href={`/operador/cpf/${row.cpf}`}>Ficha do cliente</Link>{row.sale_id && appOfSale.get(row.sale_id) && <Link className="button-secondary" href={`/operador/solicitacoes/${appOfSale.get(row.sale_id)}`}>Abrir a venda</Link>}{structuredIds.has(row.id) && <Link className="button-primary" href={`/operador/renegociacoes/${row.id}`}>Analisar proposta de renegociação</Link>}</div>
    <div className="desk-thread">
      <article className="desk-bubble is-customer"><small>{row.customer_name} · {formatDateTime(row.created_at)}</small><p>{row.message}</p></article>
      {row.response && <article className="desk-bubble is-team"><small>CredMaisPay · {formatDateTime(row.responded_at!)}</small><p>{row.response}</p></article>}
    </div>
    {attachments.filter((file) => file.request_id === row.id).length > 0 && <div className="request-attachments"><strong>Anexos e versões</strong>{attachments.filter((file) => file.request_id === row.id).map((file, index) => <article key={file.id}>{file.storage_removed_at ? <span className="status-explainer">Arquivo removido pela política de retenção em {formatDateTime(file.storage_removed_at)}</span> : <a className="button-secondary" href={`/api/operador/anexo/${file.id}`} target="_blank" rel="noreferrer">{file.mime_type === "application/pdf" ? "PDF" : "Foto"} {index + 1} · {file.superseded_by ? "Versão anterior" : "Atual"}</a>}<small className="block mt-2">Enviado em {formatDateTime(file.created_at)}</small></article>)}</div>}
    {(row.status === "open" || row.status === "answered") && <form action={answerCustomerRequest} className="decision-form desk-reply">
      <input type="hidden" name="id" value={row.id} /><input type="hidden" name="voltar" value={listHref(page).split("?")[1]} />
      <div className="form-field"><label htmlFor={`resp-${row.id}`}>Resposta ao cliente</label><QuickReplies target={`resp-${row.id}`} replies={replies ?? []} vars={{ nome: row.customer_name, loja: row.store_id ? storeName.get(row.store_id) : undefined }} /><textarea id={`resp-${row.id}`} name="response" rows={4} required minLength={2} maxLength={2000} placeholder="Escreva a resposta. Ela chega ao cliente pelo app e por WhatsApp ou e-mail." /></div>
      <div className="inline-actions"><PendingSubmit className="button-primary" pendingLabel="Respondendo…">Responder</PendingSubmit><PendingSubmit className="button-secondary" name="close" value="1" pendingLabel="Respondendo…">Responder e encerrar</PendingSubmit></div>
    </form>}
    <CustomerRequestHistory events={history[row.id]?.items ?? []} total={history[row.id]?.count ?? 0} open={focusedHistory === row.id}>
      <ListPagination page={focusedHistory === row.id ? historyPage : 1} count={history[row.id]?.count ?? 0} pageSize={20} href={eventPage => `${listHref(page)}&historico=${row.id}&eventos=${eventPage}#detalhe`} label={`Histórico do pedido de ${row.customer_name}`} olderLabel="Mais antigas" newerLabel="Mais recentes" />
    </CustomerRequestHistory>
    <div className="desk-detail-foot"><span className="form-microcopy break-all">Protocolo #{row.id.toUpperCase()}</span><ProtocolTaskLinks kind="atendimento" id={row.id}/>
      <ActionMenu title="Ações do atendimento"><ConfirmAction action={manageOperatorCustomerRequest} hidden={{ id: row.id, operation: row.status === "closed" || row.status === "cancelled" ? "reopen" : "close", voltar: listHref(page).split("?")[1] }} label={row.status === "closed" || row.status === "cancelled" ? "Reabrir atendimento" : "Encerrar sem nova resposta"} warning="As mensagens e os anexos serão preservados. O motivo ficará no histórico do atendimento." confirmLabel="Confirmo a alteração da situação"><label>Motivo<textarea name="reason" minLength={3} maxLength={300} required /></label></ConfirmAction></ActionMenu></div>
  </section>;
  return <div className="page-content desk-page">
    <div className="page-heading"><div><p className="eyebrow">Hoje</p><h1>Atendimento ao cliente</h1><p>Pedidos feitos pelos clientes no app: renegociação, segunda via, dados e dúvidas. A resposta chega pelo app, WhatsApp e e-mail.</p></div></div>
    {params.respondido && <div className="info-banner" role="status">{params.respondido === "app" ? "Resposta salva. Ela aparece no app do cliente, mas não foi possível avisar por WhatsApp ou e-mail." : "Resposta enviada ao cliente."}</div>}
    {params.atualizado && <div className="info-banner" role="status">Situação do atendimento atualizada. O motivo foi registrado no histórico.</div>}
    {historyError && <ErrorNote retry>Não foi possível carregar o histórico completo das respostas.</ErrorNote>}
    {params.erro && <div className="form-error" role="alert">{params.erro === "salvar" ? "Não foi possível salvar a resposta. O pedido pode já ter sido encerrado; atualize a página." : "Escreva a resposta (2 a 2000 caracteres)."}</div>}
    {requestedId && (!selected || selectedResult?.error) && <ErrorNote>Não foi possível abrir o atendimento selecionado.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os pedidos.</ErrorNote>}
    <div className="desk">
      <aside className="desk-list" aria-label="Pedidos">
        <FilterChips active={filter} items={[{ key: "abertos", label: "Aguardando", href: listHref(1, "abertos") }, { key: "respondidos", label: "Respondidos", href: listHref(1, "respondidos") }, { key: "encerrados", label: "Encerrados", href: listHref(1, "encerrados") }, { key: "nao-reconhece", label: "Não reconhece", href: listHref(1, "nao-reconhece") }, { key: "todos", label: "Todos", href: listHref(1, "todos") }]} />
        <form method="get" className="desk-search" role="search">
          <input type="hidden" name="filtro" value={filter} />
          <label className="screen-reader-only" htmlFor="request-search">Buscar por nome, CPF, loja ou protocolo</label><input id="request-search" name="q" type="search" maxLength={100} defaultValue={term} placeholder="Nome, CPF, loja ou protocolo" />
          <label className="screen-reader-only" htmlFor="request-store">Filtrar por loja</label><select id="request-store" name="loja" defaultValue={storeId}><option value="">Todas as lojas</option>{(storeOptions ?? []).map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
          <button className="button-secondary" type="submit">Buscar</button>
        </form>
        <p className="desk-count">{result?.count ?? 0} pedido(s) neste filtro</p>
        {!error && rows.length === 0 ? <div className="desk-empty"><Headset size={26} aria-hidden="true" /><strong>{filter === "abertos" ? "Ninguém esperando resposta" : "Nenhum pedido neste filtro"}</strong><span>Quando um cliente pedir ajuda pelo app, o pedido aparece aqui.</span></div>
          : <ul className="desk-items">{rows.map((row) => <li key={row.id}><Link href={openHref(row.id)} aria-current={active?.id === row.id ? "true" : undefined} className={`desk-item is-${row.status}${row.kind === "nao_reconheco" ? " is-alert" : ""}`}>
            <span className="desk-avatar" aria-hidden="true">{row.customer_name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?"}</span>
            <span className="desk-item-copy"><strong>{row.customer_name}</strong><small>{KINDS[row.kind] ?? row.kind}{row.store_id ? ` · ${storeName.get(row.store_id) ?? ""}` : ""}</small><em>{row.message}</em></span>
            <span className="desk-item-meta"><time dateTime={row.created_at}>{waitLabel(row.created_at)}</time><i>{statusLabel(row.status)}</i></span>
          </Link></li>)}</ul>}
        {!error && <ListPagination page={page} count={result?.count ?? 0} pageSize={pageSize} href={listHref} label="Páginas de atendimento ao cliente" />}
      </aside>
      <div className="desk-main">{active ? detail(active) : <div className="desk-placeholder"><Headset size={34} aria-hidden="true" /><h2>Escolha um pedido</h2><p>O pedido aberto mostra a mensagem do cliente, os anexos, o histórico e o campo de resposta.</p></div>}</div>
    </div>
  </div>;
}
