import Link from "next/link";
import { customerRpc, customerToken, requireCustomerOverview } from "@/lib/customer/session";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { caseStatus, type CasePage, type CaseAftersale, type CaseUpdate } from "@/lib/case-followup-types";
import { formatDateTime, formatDay } from "@/lib/ui/labels";
import { caseFocusedItems } from "@/lib/case-followup.mjs";
import { BackToAccount } from "../back-to-account";

export default async function CustomerAftersalesPage({ searchParams }: { searchParams: Promise<{ compra?: string; pagina?: string; filtro?: string; evento?: string; historico?: string }> }) {
  const [token, params] = await Promise.all([customerToken(), searchParams, requireCustomerOverview()]);
  const page = positivePage(params.pagina), historyPage = positivePage(params.historico);
  const saleId = /^[0-9a-f-]{36}$/i.test(params.compra ?? "") ? params.compra! : null;
  const status = ["all","sent_to_lab","ready_for_pickup","picked_up","delivery_scheduled","delivered","exchange_requested","return_requested","in_review","resolved"].includes(params.filtro ?? "") ? params.filtro! : "all";
  const eventId = /^[0-9a-f-]{36}$/i.test(params.evento ?? "") ? params.evento! : null;
  const [result, selected] = token ? await Promise.all([
    customerRpc<CasePage<CaseAftersale>>("case_followup_aftersales", { p_token: token, p_page: page, p_sale_id: saleId, p_status: status }),
    eventId ? customerRpc<CasePage<CaseAftersale>>("case_followup_aftersales", { p_token: token, p_page: 1, p_status: "all", p_event_id: eventId }) : Promise.resolve(null),
  ]) : [null, null];
  const focus = selected?.items[0];
  const items = caseFocusedItems(result?.items ?? [], focus) as CaseAftersale[];
  const history = focus && token ? await customerRpc<CasePage<CaseUpdate>>("case_followup_history", { p_event_id: focus.id, p_page: historyPage, p_token: token }) : null;
  const href = (next: number) => `/cliente/pos-venda?${new URLSearchParams({ filtro: status, pagina: String(next), ...(saleId ? { compra: saleId } : {}) })}`;
  return <><BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Pós-venda</h1><p>Acompanhe entregas, trocas e devoluções por protocolo. Estes registros não cancelam a compra nem alteram seus pagamentos.</p></div><Link className="capp-button is-secondary" href="/cliente/atendimento">Pedir ajuda no atendimento</Link>
    <form method="get" className="capp-card capp-form mt-4">{saleId && <input type="hidden" name="compra" value={saleId} />}<label htmlFor="customer-case-status">Filtrar situação</label><select id="customer-case-status" name="filtro" defaultValue={status}><option value="all">Todas</option>{["sent_to_lab","ready_for_pickup","picked_up","delivery_scheduled","delivered","exchange_requested","return_requested","in_review","resolved"].map(value => <option value={value} key={value}>{caseStatus(value)}</option>)}</select><button className="capp-button is-secondary" type="submit">Filtrar</button>{saleId && <Link href="/cliente/pos-venda">Ver todas as compras</Link>}</form>
    {!token ? <div className="capp-empty"><strong>Entre para acompanhar</strong><small>Entre com sua conta para acompanhar registros reais de pós-venda.</small><Link href="/cliente" className="capp-button">Entrar na minha conta</Link></div> : !result ? <p className="capp-toast is-bad" role="alert">Não foi possível consultar o pós-venda. Atualize para tentar novamente.</p> : <>
      <p className="capp-muted">{result.count} registro(s) neste filtro.</p>{result.items.length === 0 && <div className="capp-empty"><strong>Nenhum registro neste filtro</strong><small>Nenhum registro de pós-venda neste filtro. Para pedir ajuda, abra um atendimento.</small><Link href="/cliente/atendimento" className="capp-button is-secondary">Abrir um atendimento</Link></div>}
      {eventId && !focus && <p className="capp-toast is-bad" role="alert">Não foi possível abrir o protocolo selecionado. Confira o link e tente novamente.</p>}
      {items.map(item => <article className="capp-card scroll-mt-28" id={`caso-${item.id}`} key={item.id}><div className="capp-installment-head"><strong>{caseStatus(item.kind)}</strong><span className="capp-pill is-info">{caseStatus(item.status)}</span></div><p className="capp-muted break-all">Protocolo #{item.id.toUpperCase()} · {formatDateTime(item.created_at)}</p>{focus?.id === item.id && !result.items.some(row => row.id === item.id) && <p className="capp-muted">Protocolo aberto pelo link, fora desta página ou filtro. A contagem se refere à lista filtrada.</p>}<p>{item.product || "Compra no crediário"} · {item.store}</p><p className="capp-muted">Compra {item.protocol}</p>{item.scheduled_on && <p>Entrega prevista: {formatDay(item.scheduled_on)}</p>}{item.public_message && <p className="capp-answer whitespace-pre-wrap">{item.public_message}</p>}{item.updated_at && <p className="capp-muted">Atualizado em {formatDateTime(item.updated_at)}</p>}<div className="grid gap-3 mt-3"><Link className="capp-button is-secondary" href={`/cliente/compras/${item.sale_id}`}>Abrir compra</Link><Link href={`${href(page)}&evento=${item.id}#caso-${item.id}`}>Histórico deste protocolo</Link></div>
        {focus?.id === item.id && <section className="mt-4"><h2>Histórico</h2>{!history ? <p className="capp-toast is-bad" role="alert">Não foi possível consultar o histórico.</p> : <>{history.items.length === 0 && <p className="capp-muted">Nenhum acompanhamento adicional registrado.</p>}{history.items.map(update => <div className="mt-3" key={update.id}><strong>{caseStatus(update.status)}</strong><p className="capp-muted">{formatDateTime(update.created_at)}</p>{update.public_message && <p className="whitespace-pre-wrap">{update.public_message}</p>}</div>)}<ListPagination page={historyPage} count={history.count} pageSize={20} href={next => `${href(page)}&evento=${item.id}&historico=${next}#caso-${item.id}`} label="Histórico de pós-venda" /></>}</section>}
      </article>)}<ListPagination page={page} count={result.count} pageSize={20} href={href} label="Páginas de pós-venda" />
    </>}
  </>;
}
