import { randomUUID } from "node:crypto";
import Link from "next/link";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPagination, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { requireOperator } from "@/lib/operator/context";
import { queueFilters, queueHref } from "@/lib/operator/task-queue.mjs";
import { caseFocusedItems } from "@/lib/case-followup.mjs";
import { caseStatus, type CaseAftersale, type CasePage, type CaseUpdate } from "@/lib/case-followup-types";
import { formatDateTime, formatDay } from "@/lib/ui/labels";
import { recordCaseFollowup } from "@/app/actions/case-followup";
import "./operator-aftersale.css";

const PAGE_SIZE = 20;
const STAGES = [{ title: "Pedido recebido", hint: "Pedidos novos aparecem aqui" }, { title: "Em acompanhamento", hint: "Nada em acompanhamento" }, { title: "Concluído", hint: "Os concluídos ficam no filtro Acompanhamento concluído" }] as const;
const FILTERS = ["requests", "all", "sent_to_lab", "ready_for_pickup", "picked_up", "delivery_scheduled", "delivered", "exchange_requested", "return_requested", "in_review", "resolved"] as const;
const stageOf = (status: string) => ["resolved", "picked_up", "delivered"].includes(status) ? 2 : ["in_review", "sent_to_lab", "ready_for_pickup"].includes(status) ? 1 : 0;

function positivePage(value?: string) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1_000_000) : 1;
}

function protocolTaskLinks(id: string) {
  const href = queueHref(queueFilters({ protocolo_tipo: "pos-venda", protocolo: id, escopo: "participating" }));
  return <div className="pv2-task-links">
    <Link className="a2-button is-secondary" href={`${href}&nova=1#nova-tarefa`}>Criar pendência</Link>
    <Link className="a2-text-link" href={`${href}#tarefas-protocolo`}>Ver minhas pendências deste protocolo</Link>
  </div>;
}

/** After-sales (exchange and return follow-up) as a board: received, in follow-up, done. Moving a card records the next status. */
export default async function OperatorAftersalesPage({ searchParams }: { searchParams: Promise<{ filtro?: string; pagina?: string; evento?: string; historico?: string; salvo?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const page = positivePage(params.pagina), historyPage = positivePage(params.historico);
  const status = FILTERS.includes(params.filtro as typeof FILTERS[number]) ? params.filtro! : "requests";
  const eventId = /^[0-9a-f-]{36}$/i.test(params.evento ?? "") ? params.evento! : null;
  const [{ data, error }, selectedResult] = await Promise.all([
    client.rpc("case_followup_aftersales", { p_page: page, p_status: status }),
    eventId ? client.rpc("case_followup_aftersales", { p_page: 1, p_status: "all", p_event_id: eventId }) : Promise.resolve(null),
  ]);
  const result = data as CasePage<CaseAftersale> | null;
  const focus = (selectedResult?.data as CasePage<CaseAftersale> | null)?.items[0];
  const items = caseFocusedItems(result?.items ?? [], focus) as CaseAftersale[];
  const historyResult = focus ? await client.rpc("case_followup_history", { p_event_id: focus.id, p_page: historyPage }) : null;
  const history = historyResult?.data as CasePage<CaseUpdate> | null;
  const href = (next: number) => `/operador/pos-venda?filtro=${status}&pagina=${next}`;
  const columns = STAGES.map((stage, index) => ({ ...stage, items: items.filter((item) => stageOf(item.status) === index) }));

  // The same follow-up form powers starting, concluding, reopening and adding a note; only the selected status changes.
  const followupForm = (item: CaseAftersale, next: "in_review" | "resolved") => <form action={recordCaseFollowup} className="pv2-followup-form">
    <input type="hidden" name="id" value={item.id} />
    <input type="hidden" name="request_key" value={randomUUID()} />
    <input type="hidden" name="pagina" value={page} />
    <label className="a2-field">Etapa que aparece para o cliente<select name="status" defaultValue={next}><option value="in_review">Em acompanhamento</option><option value="resolved">Acompanhamento concluído</option></select></label>
    <fieldset className="pv2-message-fields">
      <legend>Registro da equipe</legend>
      <label className="a2-field">Nota interna da CredMaisPay<textarea name="notes" required minLength={3} maxLength={1000} rows={3} /><small>Visível apenas para a equipe; não aparece para o cliente nem para a loja.</small></label>
      <label className="a2-field">Mensagem no app do cliente (opcional)<textarea name="public_message" maxLength={500} rows={3} aria-describedby={`public-help-${item.id}-${next}`} /><small id={`public-help-${item.id}-${next}`}>Escreva aqui somente o que o cliente pode ler. Deixe vazio se não houver uma atualização pública.</small></label>
    </fieldset>
    <AdminSubmit className="is-primary" pendingLabel="Registrando…">Registrar acompanhamento</AdminSubmit>
  </form>;

  const actionDisclosure = (item: CaseAftersale, next: "in_review" | "resolved", label: string) => <details className="pv2-action-disclosure">
    <summary className="a2-button is-secondary">{label}</summary>
    <div className="pv2-action-panel"><header><strong>{label}</strong><span>Atualize o status e registre o contexto da ação.</span></header>{followupForm(item, next)}</div>
  </details>;

  const card = (item: CaseAftersale) => {
    const stage = stageOf(item.status);
    return <article key={item.id} id={`caso-${item.id}`} className={`pv2-card${focus?.id === item.id ? " is-focus" : ""}`}>
      <header className="pv2-card-heading"><div><strong>{item.customer_name || "Cliente"}</strong><AdminBadge tone={stage === 2 ? "success" : stage === 1 ? "info" : "warning"}>{caseStatus(item.status)}</AdminBadge></div><small>{caseStatus(item.kind)}</small></header>
      <p className="pv2-meta">{item.product || "Compra no crediário"} · {item.store}</p>
      <p className="pv2-meta">Compra {item.protocol} · {formatDateTime(item.created_at)}{item.scheduled_on ? ` · entrega ${formatDay(item.scheduled_on)}` : ""}</p>
      <p className="pv2-note"><b>Nota da loja:</b> {item.notes || "Nenhuma nota registrada."}</p>
      {item.public_message && <p className="pv2-note"><b>Mensagem pública atual:</b> {item.public_message}</p>}
      {protocolTaskLinks(item.id)}
      <div className="pv2-actions">
        {stage === 0 && actionDisclosure(item, "in_review", "Iniciar acompanhamento")}
        {stage < 2 && actionDisclosure(item, "resolved", "Concluir")}
        {stage === 2 && actionDisclosure(item, "in_review", "Reabrir")}
        <Link className="a2-button is-secondary" href={`/operador/solicitacoes/${item.application_id}`}>Abrir compra</Link>
        <Link className="a2-button is-secondary" href={`/operador/atendimentos?filtro=todos&q=${encodeURIComponent(item.customer_name ?? "")}`}>Atendimentos</Link>
        <Link className="a2-button is-secondary" href={`${href(page)}&evento=${item.id}#caso-${item.id}`}>Histórico</Link>
      </div>
      {focus?.id === item.id && !result?.items.some((row) => row.id === item.id) && <AdminAlert>Protocolo aberto pelo link, fora desta página ou filtro.</AdminAlert>}
      {focus?.id === item.id && <AdminPanel title="Histórico deste protocolo" className="pv2-history">
        {historyResult?.error || !history ? <AdminAlert tone="warning">Não foi possível carregar o histórico.</AdminAlert> : history.items.length === 0 ? <AdminEmpty title="Nenhum acompanhamento registrado" /> : <>
          <div className="pv2-history-list">{history.items.map((update) => <article key={update.id}><p><AdminBadge>{caseStatus(update.status)}</AdminBadge><time dateTime={update.created_at}>{formatDateTime(update.created_at)}</time></p><p className="pv2-history-copy"><b>Interno:</b> {update.notes}</p>{update.public_message && <p className="pv2-history-copy"><b>Público:</b> {update.public_message}</p>}</article>)}</div>
          <AdminPagination page={historyPage} count={history.count} pageSize={PAGE_SIZE} href={(next) => `${href(page)}&evento=${item.id}&historico=${next}#caso-${item.id}`} label="Histórico deste protocolo" />
        </>}
      </AdminPanel>}
    </article>;
  };

  return <AdminScreen>
    <AdminHeading eyebrow="Operação" title="Pós-venda" description="Acompanhe trocas, devoluções e entregas sem alterar dívida, estoque ou pagamentos." />
    <AdminPanel title="Filtrar casos" description="Escolha o recorte que deseja acompanhar.">
      <form method="get" className="pv2-filter-form"><label className="a2-field" htmlFor="aftersale-status">Mostrar<select name="filtro" id="aftersale-status" defaultValue={status}><option value="requests">Trocas e devoluções em aberto</option><option value="all">Todos os registros</option>{FILTERS.slice(2).map((value) => <option key={value} value={value}>{caseStatus(value)}</option>)}</select></label><button className="a2-button" type="submit">Filtrar</button></form>
    </AdminPanel>
    {params.salvo && <AdminAlert tone="success">Acompanhamento registrado. Somente o status e a mensagem pública escolhida aparecem para o cliente.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">Não foi possível registrar. Confira os campos e tente novamente.</AdminAlert>}
    {(error || !result) && <AdminAlert tone="danger">Não foi possível carregar os registros de pós-venda. Atualize a página e tente novamente.</AdminAlert>}
    {eventId && (!focus || selectedResult?.error) && <AdminAlert tone="warning">Não foi possível abrir o protocolo selecionado. Confira o link e tente novamente.</AdminAlert>}
    {result && <>
      <AdminMetrics>{columns.map((column) => <AdminMetric key={column.title} label={column.title} value={column.items.length} hint={column.hint} />)}<AdminMetric label="Neste filtro" value={result.count} hint="Registros encontrados" /></AdminMetrics>
      {result.items.length === 0 && !focus ? <AdminEmpty title="Nenhum registro neste filtro" description="Quando uma loja registrar troca, devolução ou entrega, o caso entra em Pedido recebido e avança conforme você acompanha." action={<Link className="a2-button" href="/operador/pos-venda?filtro=all">Ver todos os registros</Link>} /> : <div className="pv2-board">{columns.map((column) => <AdminPanel key={column.title} title={column.title} description={column.hint} className="pv2-lane">
        {column.items.length === 0 ? <AdminEmpty title="Nenhum caso nesta etapa" /> : <div className="pv2-card-list">{column.items.map(card)}</div>}
      </AdminPanel>)}</div>}
      <AdminPagination page={page} count={result.count} pageSize={PAGE_SIZE} href={href} label="Páginas de pós-venda" />
    </>}
  </AdminScreen>;
}
