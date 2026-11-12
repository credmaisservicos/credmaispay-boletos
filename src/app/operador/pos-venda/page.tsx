import { ModalAction } from "@/components/modal-action";
import { ProtocolTaskLinks } from "@/components/operator/protocol-task-links";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireOperator } from "@/lib/operator/context";
import { ErrorNote } from "@/components/ui";
import { PendingSubmit } from "@/components/pending-submit";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { caseStatus, type CasePage, type CaseAftersale, type CaseUpdate } from "@/lib/case-followup-types";
import { formatDateTime, formatDay } from "@/lib/ui/labels";
import { recordCaseFollowup } from "@/app/actions/case-followup";
import { caseFocusedItems } from "@/lib/case-followup.mjs";

export default async function OperatorAftersalesPage({ searchParams }: { searchParams: Promise<{ filtro?: string; pagina?: string; evento?: string; historico?: string; salvo?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const page = positivePage(params.pagina), historyPage = positivePage(params.historico);
  const status = ["requests", "all", "delivery_scheduled", "delivered", "exchange_requested", "return_requested", "in_review", "resolved"].includes(params.filtro ?? "") ? params.filtro! : "requests";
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
  return <div className="page-content"><div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Pós-venda</h1><p>Pedidos de troca e devolução aparecem uma vez por protocolo de origem. Registre acompanhamento sem alterar dívida, estoque ou pagamentos.</p></div></div>
    {params.salvo && <p className="info-banner" role="status">Acompanhamento registrado. Somente o status e a mensagem pública escolhida aparecem para o cliente.</p>}
    {params.erro && <p className="form-error" role="alert">Não foi possível registrar. Confira os campos e tente novamente.</p>}
    <form method="get" className="search-form"><label className="screen-reader-only" htmlFor="aftersale-status">Situação</label><select name="filtro" id="aftersale-status" defaultValue={status}><option value="requests">Trocas e devoluções em aberto</option><option value="all">Todos os registros</option>{["delivery_scheduled","delivered","exchange_requested","return_requested","in_review","resolved"].map(value => <option key={value} value={value}>{caseStatus(value)}</option>)}</select><button className="button-secondary" type="submit">Filtrar</button></form>
    {(error || !result) && <ErrorNote retry>Não foi possível carregar os registros de pós-venda.</ErrorNote>}
    {eventId && (!focus || selectedResult?.error) && <ErrorNote>Não foi possível abrir o protocolo selecionado. Confira o link e tente novamente.</ErrorNote>}
    {result && <><p className="form-microcopy">{result.count} registro(s) neste filtro.</p>{result.items.length === 0 && <p className="empty-state">Nenhum registro neste filtro.</p>}
      <div className="grid gap-4">{items.map(item => <section key={item.id} id={`caso-${item.id}`} className="detail-card case-card scroll-mt-28"><div className="flex flex-wrap items-start justify-between gap-3"><h2>{caseStatus(item.kind)} · {item.customer_name}</h2><span className="status-pill status-review">{caseStatus(item.status)}</span></div><ol className="case-steps" aria-label="Etapas do protocolo">{[["requested", "Pedido recebido"], ["in_review", "Em acompanhamento"], ["resolved", "Concluído"]].map(([key, label], index) => { const current = item.status === "resolved" ? 2 : item.status === "in_review" ? 1 : 0; return <li key={key} className={index < current ? "is-done" : index === current ? "is-current" : undefined}><b>{index + 1}</b><span>{label}</span></li>; })}</ol><p className="form-microcopy mt-2 break-all">Protocolo pós-venda #{item.id.toUpperCase()} · {formatDateTime(item.created_at)}</p>{focus?.id === item.id && !result.items.some(row => row.id === item.id) && <p className="info-banner mt-3">Protocolo aberto pelo link, fora desta página ou filtro. A contagem abaixo se refere à lista filtrada.</p>}<p className="mt-2">{item.product || "Compra no crediário"} · {item.store} · Compra {item.protocol}</p>{item.scheduled_on && <p>Data de entrega: {formatDay(item.scheduled_on)}</p>}<p className="mt-3 whitespace-pre-wrap"><strong>Nota interna da loja:</strong> {item.notes}</p>{item.public_message && <p className="status-explainer mt-3 whitespace-pre-wrap"><strong>Mensagem pública atual:</strong> {item.public_message}</p>}
        <ProtocolTaskLinks kind="pos-venda" id={item.id}/><div className="mt-3 flex flex-wrap gap-3"><Link className="table-link" href={`/operador/solicitacoes/${item.application_id}`}>Abrir compra, atendimento e cancelamento</Link><Link className="table-link" href={`/operador/atendimentos?filtro=todos&q=${encodeURIComponent(item.customer_name ?? "")}`}>Atendimentos do cliente</Link><Link className="table-link" href={`${href(page)}&evento=${item.id}#caso-${item.id}`}>Ver histórico</Link></div>
        {focus?.id === item.id && <div className="mt-4 border-t border-line pt-3"><h3>Histórico deste protocolo</h3>{historyResult?.error || !history ? <ErrorNote>Não foi possível carregar o histórico.</ErrorNote> : <>{history.items.length === 0 && <p className="form-microcopy">Nenhum acompanhamento registrado.</p>}{history.items.map(update => <article className="mt-3" key={update.id}><p><strong>{caseStatus(update.status)}</strong> · {formatDateTime(update.created_at)}</p><p className="whitespace-pre-wrap">Interno: {update.notes}</p>{update.public_message && <p className="whitespace-pre-wrap">Público: {update.public_message}</p>}</article>)}<ListPagination page={historyPage} count={history.count} pageSize={20} href={next => `${href(page)}&evento=${item.id}&historico=${next}#caso-${item.id}`} label="Histórico deste protocolo" /></>}</div>}
        <ModalAction label="Registrar acompanhamento" title="Registrar acompanhamento"><form action={recordCaseFollowup} className="mt-3 grid gap-4"><input type="hidden" name="id" value={item.id} /><input type="hidden" name="request_key" value={randomUUID()} /><input type="hidden" name="pagina" value={page} />
          <div className="form-field"><label htmlFor={`status-${item.id}`}>Status público seguro</label><select id={`status-${item.id}`} name="status" defaultValue="in_review"><option value="in_review">Em acompanhamento</option><option value="resolved">Acompanhamento concluído</option></select></div>
          <div className="form-field"><label htmlFor={`notes-${item.id}`}>Nota interna do operador</label><textarea id={`notes-${item.id}`} name="notes" required minLength={3} maxLength={1000} rows={3} /><p className="form-microcopy">Não aparece para o cliente nem para a loja.</p></div>
          <div className="form-field"><label htmlFor={`public-${item.id}`}>Mensagem pública ao cliente (opcional)</label><textarea id={`public-${item.id}`} name="public_message" maxLength={500} rows={3} /><p className="form-microcopy">Ao preencher, este texto aparece no app. Não significa estorno ou cancelamento financeiro.</p></div><div><PendingSubmit className="button-primary" pendingLabel="Registrando…">Registrar acompanhamento</PendingSubmit></div>
        </form></ModalAction>
      </section>)}</div><ListPagination page={page} count={result.count} pageSize={20} href={href} label="Páginas de pós-venda" />
    </>}
  </div>;
}
