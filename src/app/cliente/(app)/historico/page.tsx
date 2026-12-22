import { readTimelineEvent } from "@/app/actions/panel-completion";
import { PendingSubmit } from "@/components/pending-submit";
import Link from "next/link";
import { customerRpc, customerToken, requireCustomerOverview } from "@/lib/customer/session";
import { CUSTOMER_TIMELINE_KINDS, customerTimelineHref, customerTimelineKind } from "@/lib/customer/timeline.mjs";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { formatDateTime } from "@/lib/ui/labels";
import { SensitiveText } from "../sensitive-text";
import { BackToAccount } from "../back-to-account";
import { CustomerRecordsNav } from "../customer-records-nav";
import { requestThreadHref } from "../navigation.mjs";
import { customerDemoActive } from "@/lib/customer/demo";

type TimelineItem = {
  read_at:string|null; id: string; kind: string; title: string; message: string | null; created_at: string; source_id: string;
  request_id: string | null; interest_id: string | null; sale_id: string | null; protocol: string | null; store_name: string | null;
};
type TimelinePage = { items: TimelineItem[]; count: number; unread_count:number };

export default async function CustomerHistoryPage({ searchParams }: { searchParams: Promise<{ pagina?: string; tipo?: string; novidades?:string; atualizado?:string; erro?:string }> }) {
  const [token, params] = await Promise.all([customerToken(), searchParams, requireCustomerOverview()]);
  const demo = !token && await customerDemoActive();
  const page = positivePage(params.pagina), kind = customerTimelineKind(params.tipo), unread=params.novidades==="1";
  const result = token ? await customerRpc<TimelinePage>("customer_timeline_inbox", { p_token: token, p_page: page, p_kind: kind, p_unread:unread }) : null;
  const href = (next: number) => `/cliente/historico?${new URLSearchParams({ pagina: String(next), ...(kind ? { tipo: kind } : {}), ...(unread ? {novidades:"1"} : {}) })}`;
  return <>
    <BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Meu histórico</h1><p>Acompanhe interesses, pedidos e pós-venda em ordem de data.</p></div>
    <CustomerRecordsNav current="historico" />
    {params.atualizado && <p className="capp-toast is-good" role="status">Leitura atualizada.</p>}
    {params.erro && <p className="capp-toast is-bad" role="alert">Não foi possível atualizar a leitura. Atualize o histórico e tente novamente.</p>}
    <form method="get" className="capp-card capp-form">
      <label htmlFor="customer-history-kind">Tipo de registro</label>
      <select id="customer-history-kind" name="tipo" defaultValue={kind}><option value="">Todos os registros</option>{Object.entries(CUSTOMER_TIMELINE_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <label className="capp-check"><input type="checkbox" name="novidades" value="1" defaultChecked={unread}/> Somente não lidos</label>
      <button className="capp-button is-secondary" type="submit">Filtrar histórico</button>
    </form>
    {!token ? <div className="capp-empty"><strong>{demo ? "Disponível apenas na conta real" : "Entre para ver seu histórico"}</strong><small>{demo ? "A demonstração não consulta esse histórico." : "Entre com sua conta para consultar seu histórico real."}</small><Link href={demo ? "/cliente/inicio" : "/cliente"} className="capp-button">{demo ? "Voltar ao início" : "Entrar na minha conta"}</Link></div> : !result ? <p className="capp-toast is-bad" role="alert">Não foi possível carregar seu histórico. Atualize a página para tentar novamente.</p> : <>
      <p className="capp-muted">{result.count} registro(s) neste filtro · {result.unread_count} não lido(s) em todo o histórico.</p>
      {result.items.length === 0 ? <div className="capp-empty"><strong>Nenhum registro aqui</strong><small>Experimente outro filtro ou volte à primeira página.</small><Link href="/cliente/historico" className="capp-button is-secondary">Ver todos os registros</Link><Link href="/cliente/atendimento" className="capp-button is-secondary">Abrir um atendimento</Link></div> : <section className="capp-card" aria-label="Linha do tempo dos seus pedidos e atendimentos">
        <ol className="capp-timeline">{result.items.map(item => {
          const thread = (item.kind === "atendimento" || item.kind === "renegociacao") && item.request_id ? requestThreadHref(item.request_id) : customerTimelineHref(item);
          const [path, anchor] = thread?.split("#") ?? [];
          const context = new URLSearchParams({ voltar_historico: href(page).split("?")[1] });
          const destination = path ? `${path}${path.includes("?") ? "&" : "?"}${context}${anchor ? `#${anchor}` : ""}` : null;
          return <li key={item.id}>
            <strong>{item.title}</strong> <span className="capp-pill">{CUSTOMER_TIMELINE_KINDS[customerTimelineKind(item.kind) as keyof typeof CUSTOMER_TIMELINE_KINDS] ?? "Atividade"}</span>{!item.read_at && <span className="capp-pill is-info">Não lido</span>}
            <span><time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time>{item.store_name ? ` · ${item.store_name}` : ""}</span>
            <p className="capp-muted break-all">Protocolo #{item.source_id.toUpperCase()}{item.protocol ? ` · Compra ${item.protocol}` : ""}</p>
            {item.message && <p className="whitespace-pre-wrap break-words"><SensitiveText>{item.message}</SensitiveText></p>}
            <form action={readTimelineEvent} className="mt-2">
              {Object.entries({event_key:item.id,event_at:item.created_at,operation:item.read_at?"unread":"read",tipo:kind,novidades:unread?"1":"",pagina:String(page)}).map(([key,value])=><input type="hidden" key={key} name={key} value={value}/>)}
              <PendingSubmit className="capp-button is-secondary">{item.read_at ? "Marcar como não lido" : "Marcar como lido"}</PendingSubmit>
            </form>
            <p className="capp-muted mt-2">{item.kind==="interesse" ? "Próxima ação: acompanhe o contato da loja em seus interesses." : item.kind==="pos_venda" ? "Próxima ação: abra o protocolo para conferir o acompanhamento publicado." : "Próxima ação: abra o atendimento para conferir as mensagens e responder, se necessário."}</p>
            {destination && <Link href={destination}>{item.kind === "interesse" ? "Ver interesses" : item.kind === "pos_venda" ? "Abrir protocolo de pós-venda" : "Abrir atendimento"}</Link>}
          </li>;
        })}</ol>
      </section>}
      <ListPagination page={page} count={result.count} pageSize={25} href={href} label="Páginas do seu histórico" olderLabel="Mais antigos" newerLabel="Mais recentes" />
    </>}
  </>;
}
