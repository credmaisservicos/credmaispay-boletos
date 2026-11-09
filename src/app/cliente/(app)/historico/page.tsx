import Link from "next/link";
import { customerRpc, customerToken, requireCustomerOverview } from "@/lib/customer/session";
import { CUSTOMER_TIMELINE_KINDS, customerTimelineHref, customerTimelineKind } from "@/lib/customer/timeline.mjs";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { formatDateTime } from "@/lib/ui/labels";
import { SensitiveText } from "../sensitive-text";

type TimelineItem = {
  id: string; kind: string; title: string; message: string | null; created_at: string; source_id: string;
  request_id: string | null; interest_id: string | null; sale_id: string | null; protocol: string | null; store_name: string | null;
};
type TimelinePage = { items: TimelineItem[]; count: number };

export default async function CustomerHistoryPage({ searchParams }: { searchParams: Promise<{ pagina?: string; tipo?: string }> }) {
  const [token, params] = await Promise.all([customerToken(), searchParams, requireCustomerOverview()]);
  const page = positivePage(params.pagina), kind = customerTimelineKind(params.tipo);
  const result = token ? await customerRpc<TimelinePage>("customer_timeline_page", { p_token: token, p_page: page, p_kind: kind }) : null;
  const href = (next: number) => `/cliente/historico?${new URLSearchParams({ pagina: String(next), ...(kind ? { tipo: kind } : {}) })}`;
  return <>
    <h1 className="capp-title">Meu histórico</h1>
    <p className="capp-muted">Seus interesses de compra, pedidos e atendimentos, do mais recente ao mais antigo.</p>
    <form method="get" className="capp-card capp-form">
      <label htmlFor="customer-history-kind">Tipo de registro</label>
      <select id="customer-history-kind" name="tipo" defaultValue={kind}><option value="">Todos os registros</option>{Object.entries(CUSTOMER_TIMELINE_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <button className="capp-button is-secondary" type="submit">Filtrar histórico</button>
    </form>
    {!token ? <p className="capp-empty">Entre com sua conta para consultar seu histórico real.</p> : !result ? <p className="capp-toast is-bad" role="alert">Não foi possível carregar seu histórico. Atualize a página para tentar novamente.</p> : <>
      <p className="capp-muted">{result.count} registro(s) neste filtro.</p>
      {result.items.length === 0 ? <p className="capp-empty">Nenhum registro nesta página. Experimente outro filtro ou volte à primeira página.</p> : <section className="capp-card" aria-label="Linha do tempo dos seus pedidos e atendimentos">
        <ol className="capp-timeline">{result.items.map(item => {
          const destination = customerTimelineHref(item);
          return <li key={item.id}>
            <strong>{item.title}</strong>
            <span><time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time>{item.store_name ? ` · ${item.store_name}` : ""}</span>
            <p className="capp-muted break-all">Protocolo #{item.source_id.toUpperCase()}{item.protocol ? ` · Compra ${item.protocol}` : ""}</p>
            {item.message && <p className="whitespace-pre-wrap break-words"><SensitiveText>{item.message}</SensitiveText></p>}
            {destination && <Link href={destination}>{item.kind === "interesse" ? "Ver interesses" : item.kind === "pos_venda" ? "Abrir protocolo de pós-venda" : "Abrir atendimento"}</Link>}
          </li>;
        })}</ol>
      </section>}
      <ListPagination page={page} count={result.count} pageSize={25} href={href} label="Páginas do seu histórico" olderLabel="Mais antigos" newerLabel="Mais recentes" />
    </>}
  </>;
}
