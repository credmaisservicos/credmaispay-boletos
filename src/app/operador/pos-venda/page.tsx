import { ModalAction } from "@/components/modal-action";
import { ProtocolTaskLinks } from "@/components/operator/protocol-task-links";
import { CountUp } from "@/components/operator/count-up";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { requireOperator } from "@/lib/operator/context";
import { ErrorNote } from "@/components/ui";
import { PendingSubmit } from "@/components/pending-submit";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { caseStatus, type CasePage, type CaseAftersale, type CaseUpdate } from "@/lib/case-followup-types";
import { formatDateTime, formatDay } from "@/lib/ui/labels";
import { recordCaseFollowup } from "@/app/actions/case-followup";
import { caseFocusedItems } from "@/lib/case-followup.mjs";
import "./pos-venda.css";

const STAGES = [{ title: "Pedido recebido", hint: "Pedidos novos aparecem aqui" }, { title: "Em acompanhamento", hint: "Nada em acompanhamento" }, { title: "Concluído", hint: "Os concluídos ficam no filtro Acompanhamento concluído" }] as const;
const stageOf = (status: string) => ["resolved", "picked_up", "delivered"].includes(status) ? 2 : ["in_review", "sent_to_lab", "ready_for_pickup"].includes(status) ? 1 : 0;

/** After-sales (exchange and return follow-up) as a board: received, in follow-up, done. Moving a card means recording the follow-up with the next status. */
export default async function OperatorAftersalesPage({ searchParams }: { searchParams: Promise<{ filtro?: string; pagina?: string; evento?: string; historico?: string; salvo?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const page = positivePage(params.pagina), historyPage = positivePage(params.historico);
  const status = ["requests", "all", "sent_to_lab", "ready_for_pickup", "picked_up", "delivery_scheduled", "delivered", "exchange_requested", "return_requested", "in_review", "resolved"].includes(params.filtro ?? "") ? params.filtro! : "requests";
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

  // The same follow-up form behind "Iniciar acompanhamento", "Concluir" and "Registrar nota": only the status changes.
  const followupForm = (item: CaseAftersale, next: "in_review" | "resolved") => <form action={recordCaseFollowup} className="mt-3 grid gap-4"><input type="hidden" name="id" value={item.id} /><input type="hidden" name="request_key" value={randomUUID()} /><input type="hidden" name="pagina" value={page} />
    <div className="form-field"><label htmlFor={`status-${item.id}-${next}`}>Status público seguro</label><select id={`status-${item.id}-${next}`} name="status" defaultValue={next}><option value="in_review">Em acompanhamento</option><option value="resolved">Acompanhamento concluído</option></select></div>
    <div className="form-field"><label htmlFor={`notes-${item.id}-${next}`}>Nota interna do operador</label><textarea id={`notes-${item.id}-${next}`} name="notes" required minLength={3} maxLength={1000} rows={3} /><p className="form-microcopy">Não aparece para o cliente nem para a loja.</p></div>
    <div className="form-field"><label htmlFor={`public-${item.id}-${next}`}>Mensagem pública ao cliente (opcional)</label><textarea id={`public-${item.id}-${next}`} name="public_message" maxLength={500} rows={3} /><p className="form-microcopy">Ao preencher, este texto aparece no app. Não significa estorno ou cancelamento financeiro.</p></div><div><PendingSubmit className="button-primary" pendingLabel="Registrando…">Registrar acompanhamento</PendingSubmit></div>
  </form>;

  const card = (item: CaseAftersale) => {
    const stage = stageOf(item.status);
    return <article key={item.id} id={`caso-${item.id}`} className={`pv-card scroll-mt-28${focus?.id === item.id ? " is-focus" : ""}`}>
      <div className="pv-top"><strong>{item.customer_name}</strong><span className="status-pill status-review">{caseStatus(item.status)}</span></div>
      <small>{caseStatus(item.kind)} · {item.product || "Compra no crediário"} · {item.store}</small>
      <small>Compra {item.protocol} · {formatDateTime(item.created_at)}{item.scheduled_on ? ` · entrega ${formatDay(item.scheduled_on)}` : ""}</small>
      <p className="pv-note"><b>Nota da loja:</b> {item.notes}</p>
      {item.public_message && <p className="pv-note"><b>Mensagem pública atual:</b> {item.public_message}</p>}
      <ProtocolTaskLinks kind="pos-venda" id={item.id} />
      <div className="pv-acts">
        {stage === 0 && <ModalAction label="Iniciar acompanhamento" title="Iniciar acompanhamento" triggerClassName="ob-btn is-dark">{followupForm(item, "in_review")}</ModalAction>}
        {stage < 2 && <ModalAction label="Concluir" title="Concluir acompanhamento" triggerClassName="ob-btn">{followupForm(item, "resolved")}</ModalAction>}
        {stage === 2 && <ModalAction label="Reabrir" title="Reabrir acompanhamento" triggerClassName="ob-btn">{followupForm(item, "in_review")}</ModalAction>}
        <Link className="ob-btn" href={`/operador/solicitacoes/${item.application_id}`}>Abrir compra</Link>
        <Link className="ob-btn" href={`/operador/atendimentos?filtro=todos&q=${encodeURIComponent(item.customer_name ?? "")}`}>Atendimentos</Link>
        <Link className="ob-btn" href={`${href(page)}&evento=${item.id}#caso-${item.id}`}>Histórico</Link>
      </div>
      {focus?.id === item.id && !result?.items.some((row) => row.id === item.id) && <p className="info-banner">Protocolo aberto pelo link, fora desta página ou filtro.</p>}
      {focus?.id === item.id && <div className="pv-history"><h3>Histórico deste protocolo</h3>{historyResult?.error || !history ? <ErrorNote>Não foi possível carregar o histórico.</ErrorNote> : <>{history.items.length === 0 && <p className="form-microcopy">Nenhum acompanhamento registrado.</p>}{history.items.map((update) => <article key={update.id}><p><b>{caseStatus(update.status)}</b> · {formatDateTime(update.created_at)}</p><p className="whitespace-pre-wrap">Interno: {update.notes}</p>{update.public_message && <p className="whitespace-pre-wrap">Público: {update.public_message}</p>}</article>)}<ListPagination page={historyPage} count={history.count} pageSize={20} href={(next) => `${href(page)}&evento=${item.id}&historico=${next}#caso-${item.id}`} label="Histórico deste protocolo" /></>}</div>}
    </article>;
  };

  return <div className="page-content ob-page pv-page">
    <header className="ob-hello">
      <div><p>Pedidos de troca e devolução aparecem uma vez por protocolo de origem. Registre acompanhamento sem alterar dívida, estoque ou pagamentos.</p><h1>Pós-venda</h1></div>
      <form method="get" className="pv-filter"><label htmlFor="aftersale-status">Mostrar</label><select name="filtro" id="aftersale-status" defaultValue={status}><option value="requests">Trocas e devoluções em aberto</option><option value="all">Todos os registros</option>{["sent_to_lab", "ready_for_pickup", "picked_up", "delivery_scheduled", "delivered", "exchange_requested", "return_requested", "in_review", "resolved"].map((value) => <option key={value} value={value}>{caseStatus(value)}</option>)}</select><button className="ob-btn is-dark" type="submit">Filtrar</button></form>
    </header>
    {params.salvo && <p className="info-banner" role="status">Acompanhamento registrado. Somente o status e a mensagem pública escolhida aparecem para o cliente.</p>}
    {params.erro && <p className="form-error" role="alert">Não foi possível registrar. Confira os campos e tente novamente.</p>}
    {(error || !result) && <ErrorNote retry>Não foi possível carregar os registros de pós-venda.</ErrorNote>}
    {eventId && (!focus || selectedResult?.error) && <ErrorNote>Não foi possível abrir o protocolo selecionado. Confira o link e tente novamente.</ErrorNote>}

    {result && <>
      <ul className="pv-counts om-stagger" aria-label="Resumo">{columns.map((column) => <li key={column.title}><b><CountUp value={column.items.length} /></b><span>{column.title}</span></li>)}<li><b><CountUp value={result.count} /></b><span>neste filtro</span></li></ul>
      {result.items.length === 0 && !focus ? <section className="ob-card pv-empty"><CheckCircle2 size={26} aria-hidden="true" /><strong>Nenhum registro neste filtro.</strong><span>Quando uma loja registrar troca, devolução ou entrega, o card entra em Pedido recebido e anda até Concluído conforme você acompanha.</span><Link className="ob-btn is-dark" href="/operador/pos-venda?filtro=all">Ver todos os registros</Link></section> : <div className="ob-cols pv-board">{columns.map((column) => <section key={column.title} className="ob-col" aria-label={column.title}>
        <header><span>{column.title}</span><span>{column.items.length}</span></header>
        {column.items.length === 0 ? <p className="ob-ghost">{column.hint}</p> : column.items.map(card)}
      </section>)}</div>}
      <ListPagination page={page} count={result.count} pageSize={20} href={href} label="Páginas de pós-venda" />
    </>}
  </div>;
}
