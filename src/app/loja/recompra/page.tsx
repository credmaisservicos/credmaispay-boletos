import Link from "next/link";
import { MessageCircle, Search } from "lucide-react";
import "./recompra.css";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import { PreapprovalBadge, type Preapproval } from "@/components/store/preapproval-badge";
import { requireStoreCan } from "@/lib/store/context";
import { storeContactPhone, storeListPage, storeQueryText } from "@/lib/store/list-filters";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { StoreCrumb } from "@/components/store/store-crumb";

type Candidate = { customer_id: string; full_name: string; phone: string; purchases: number; paid: number; total: number; open_cents: number; last_sale_at: string };
type Params = { q?: string; filtro?: string; ordem?: string; pagina?: string };
const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");

export default async function StoreRepurchasePage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, storeName } = await requireStoreCan("vender");
  const params = await searchParams;
  const q = storeQueryText(params.q), status = ["quitados", "pagando"].includes(params.filtro ?? "") ? params.filtro! : "";
  const order = ["nome", "recentes"].includes(params.ordem ?? "") ? params.ordem! : "pagos";
  const { data, error } = await client.rpc("store_repurchase_candidates");
  const all = ((data ?? []) as Candidate[]).map(row => ({ ...row, paid: Number(row.paid), total: Number(row.total), purchases: Number(row.purchases), open_cents: Number(row.open_cents) }));
  const digits = q.replace(/\D/g, "");
  const filtered = all.filter(row => (!q || normalize(row.full_name).includes(normalize(q)) || (digits.length >= 4 && (row.phone ?? "").replace(/\D/g, "").includes(digits))) && (!status || (status === "quitados" ? row.paid >= row.total : row.paid < row.total)))
    .sort((a, b) => (order === "nome" ? a.full_name.localeCompare(b.full_name, "pt-BR") : order === "recentes" ? b.last_sale_at.localeCompare(a.last_sale_at) : b.paid / Math.max(1, b.total) - a.paid / Math.max(1, a.total)) || a.customer_id.localeCompare(b.customer_id));
  const pageSize = 25, page = Math.min(storeListPage(params.pagina), Math.max(1, Math.ceil(filtered.length / pageSize)));
  const rows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const { data: offers, error: offersError } = rows.length ? await client.rpc("store_customer_preapprovals", { p_customer_ids: rows.map(row => row.customer_id) }) : { data: [], error: null };
  const offerByCustomer = new Map(((offers ?? []) as (Preapproval & { customer_id: string })[]).map(row => [row.customer_id, row]));
  const href = (next: number) => `/loja/recompra?${new URLSearchParams({ q, filtro: status, ordem: order, pagina: String(next) })}`;
  const paidOff = all.filter((row) => row.paid >= row.total).length;
  return <div className="page-content store-list-page ob-page rc-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Clientes" href="/loja/clientes">Prontos para nova compra</StoreCrumb><h1>Prontos para nova compra</h1><p>Clientes sem atraso e com metade das parcelas paga, com a oferta pronta para mandar no WhatsApp.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/clientes">Ver clientes</Link><Link className="ob-btn" href="/loja/simulador">Simular parcelas</Link></div></header>
    <div className="ob-grid rc-kpis om-stagger">
      <section className="ob-card ob-dark"><div className="ob-head"><h2>Oportunidades</h2><span className="ob-quiet"><span className="om-live" aria-hidden /> hoje</span></div><div className="ob-kpi"><div><strong className="ob-big">{error ? "—" : <CountUp value={all.length} />}</strong><small>cliente(s) prontos para voltar</small></div></div></section>
      <section className="ob-card"><div className="ob-head"><h2>Quitaram tudo</h2></div><div className="ob-kpi"><div><strong className="ob-big">{error ? "—" : <CountUp value={paidOff} />}</strong><small>os que mais aceitam uma nova compra</small></div></div></section>
      <section className="ob-card"><div className="ob-head"><h2>Ainda em aberto</h2></div><div className="ob-kpi"><div><strong className="ob-big">{error ? "—" : formatCents(all.reduce((sum, row) => sum + row.open_cents, 0))}</strong><small>nos carnês desses clientes</small></div></div></section>
    </div>
    <form method="get" className="rc-filters">
      <label className="ob-search" htmlFor="rc-q"><Search size={16} aria-hidden /><span className="screen-reader-only">Buscar cliente</span><input id="rc-q" name="q" type="search" defaultValue={q} maxLength={100} placeholder="Nome ou telefone…" /><button className="ob-chip is-on" type="submit">Buscar</button></label>
      <label className="rc-select" htmlFor="rc-f">Pagamento<select id="rc-f" name="filtro" defaultValue={status}><option value="">Todos os elegíveis</option><option value="quitados">Quitaram tudo</option><option value="pagando">Ainda pagando</option></select></label>
      <label className="rc-select" htmlFor="rc-o">Ordenação<select id="rc-o" name="ordem" defaultValue={order}><option value="pagos">Maior percentual pago</option><option value="recentes">Compra mais recente</option><option value="nome">Nome</option></select></label>
      {(q || status || order !== "pagos") && <Link className="ob-chip" href="/loja/recompra">Limpar filtros</Link>}
    </form>
    {!error && <p className="store-result-summary" role="status">{filtered.length} cliente(s) no filtro, de {all.length} retornado(s). O serviço retorna até 300 candidatos por vez.</p>}
    {error && <ErrorNote retry>Não foi possível consultar os clientes elegíveis.</ErrorNote>}
    {offersError && <ErrorNote retry>As ofertas de crédito não puderam ser conferidas. Nenhuma oferta foi presumida.</ErrorNote>}
    {!error && !rows.length && <section className="ob-card rc-empty">{q || status
      ? <EmptyGuide title="Nenhum cliente neste filtro" text="Tente outro nome ou mostre todos os elegíveis." guide="nova-compra"><Link className="ob-btn is-dark" href="/loja/recompra">Limpar filtros</Link></EmptyGuide>
      : <><div className="rc-ghost" aria-hidden><span /><i /><span /></div><EmptyGuide title="Os cupons aparecem aqui" text="Quando um cliente pagar metade do carnê sem atraso, ele vira um cupom com a mensagem de nova compra pronta para o WhatsApp." guide="nova-compra" steps={[
        { label: "Veja quem já é cliente recorrente", hint: "Duas compras ou mais na loja", href: "/loja/clientes?filtro=recorrentes" },
        { label: "Faça o pós-venda das compras recentes", hint: "Cliente bem atendido volta a comprar", href: "/loja/pos-venda" },
      ]} /></>}</section>}
    {!error && rows.length > 0 && <ul className="rc-grid om-stagger">{rows.map(row => {
      const phone = storeContactPhone(row.phone ?? ""), done = row.paid >= row.total, percentage = Math.min(100, Math.max(0, Math.round(row.paid / Math.max(1, row.total) * 100)));
      const message = `Olá, ${row.full_name.split(" ")[0]}! Aqui é da ${storeName}. Obrigado por pagar seu crediário em dia! Temos novidades na loja. Quer conhecer as opções de compra no carnê? Uma nova proposta depende de análise.`;
      return <li key={row.customer_id} className="ob-card rc-coupon om-lift">
        <div className="rc-top"><div><Link href={`/loja/clientes/${row.customer_id}`} className="row-title">{row.full_name}</Link><small>{row.purchases} compra(s) · última em {formatDateTime(row.last_sale_at)}</small></div><span className={`status-pill ${done ? "status-approved" : "status-review"}`}>{done ? "Quitou tudo" : `${percentage}% pago`}</span></div>
        <PreapprovalBadge preapproval={offerByCustomer.get(row.customer_id)} />
        <div className="rc-tear" aria-hidden />
        <div className="rc-mid"><div><small>{row.paid} de {row.total} parcelas</small><span className="progress-line repurchase-progress" role="progressbar" aria-label={`${row.paid} de ${row.total} parcelas pagas`} aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}><span className="om-grow" style={{ width: `${percentage}%` }} /></span></div><strong>{formatCents(row.open_cents)}<small>em aberto</small></strong></div>
        <div className="rc-actions">{phone ? <a className="ob-btn is-dark" href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" aria-label={`Chamar ${row.full_name} no WhatsApp com a oferta pronta`}><MessageCircle size={16} aria-hidden /> Enviar oferta</a> : <small>Sem telefone válido</small>}<Link className="ob-btn" href={`/loja/solicitacoes/nova?cliente=${row.customer_id}`}>Nova solicitação</Link></div>
      </li>;
    })}</ul>}
    {!error && <ListPagination page={page} count={filtered.length} pageSize={pageSize} href={href} label="Páginas de clientes para nova compra" />}
  </div>;
}
