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
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Clientes" href="/loja/clientes">Recompra</StoreCrumb><h1>Recompra</h1><p>Convide clientes sem atraso e com pelo menos metade das parcelas pagas para voltar à loja.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/simulador">Simular parcelas</Link></div></header>
    <section className="ob-card ob-dark">
      <form method="get" className="store-filter-grid rc-filters" role="search" aria-label="Buscar candidatos à recompra">
        <label className="store-filter-field" htmlFor="rc-q">Cliente<input id="rc-q" name="q" type="search" defaultValue={q} maxLength={100} placeholder="Nome ou telefone" /></label>
        <label className="store-filter-field" htmlFor="rc-f">Pagamento<select id="rc-f" name="filtro" defaultValue={status}><option value="">Todos os elegíveis</option><option value="quitados">Quitaram tudo</option><option value="pagando">Ainda pagando</option></select></label>
        <label className="store-filter-field" htmlFor="rc-o">Ordenar por<select id="rc-o" name="ordem" defaultValue={order}><option value="pagos">Maior percentual pago</option><option value="recentes">Compra mais recente</option><option value="nome">Nome</option></select></label>
        <div className="ob-acts"><button className="ob-btn is-dark" type="submit"><Search size={16} aria-hidden /> Aplicar filtros</button>{(q || status || order !== "pagos") && <Link className="ob-chip" href="/loja/recompra">Limpar filtros</Link>}</div>
      </form>
      {!error && <p className="store-result-summary" role="status">{filtered.length} de {all.length} clientes na lista. O serviço retorna até 300 candidatos.</p>}
    </section>
    <dl className="ob-card rc-kpis" aria-label="Resumo dos candidatos antes dos filtros">
      <div><dt>Clientes elegíveis</dt><dd>{error ? "—" : <CountUp value={all.length} />}</dd></div>
      <div><dt>Quitaram tudo</dt><dd>{error ? "—" : paidOff}</dd></div>
      <div><dt>Saldo em aberto</dt><dd>{error ? "—" : formatCents(all.reduce((sum, row) => sum + row.open_cents, 0))}</dd></div>
    </dl>
    {error && <ErrorNote retry>Não foi possível consultar os clientes elegíveis.</ErrorNote>}
    {offersError && <ErrorNote retry>Não foi possível conferir o crédito pré-aprovado. Atualize antes de informar uma oferta de crédito.</ErrorNote>}
    {!error && !rows.length && <section className="ob-card">{q || status
      ? <EmptyGuide title="Nenhum cliente neste filtro" text="Tente outro nome ou telefone, ou limpe os filtros acima." guide="nova-compra" />
      : <EmptyGuide title="Nenhum cliente elegível agora" text="A lista é atualizada conforme os clientes pagam as parcelas." guide="nova-compra">
        <Link className="ob-btn" href="/loja/clientes?filtro=recorrentes">Ver clientes recorrentes</Link>
        <Link className="ob-btn" href="/loja/pos-venda">Abrir pós-venda</Link>
      </EmptyGuide>}</section>}
    {!error && rows.length > 0 && <ul className="rc-grid om-stagger">{rows.map(row => {
      const phone = storeContactPhone(row.phone ?? ""), done = row.paid >= row.total, percentage = Math.min(100, Math.max(0, Math.round(row.paid / Math.max(1, row.total) * 100)));
      const message = `Olá, ${row.full_name.split(" ")[0]}! Aqui é da ${storeName}. Obrigado por pagar seu crediário em dia! Temos novidades na loja. Quer conhecer as opções de compra no carnê? Uma nova proposta depende de análise.`;
      return <li key={row.customer_id} className="ob-card rc-coupon om-lift">
        <div className="rc-top"><div><Link href={`/loja/clientes/${row.customer_id}`} className="row-title">{row.full_name}</Link><small>{row.purchases} compra(s) · última em {formatDateTime(row.last_sale_at)}</small></div><span className={`status-pill ${done ? "status-approved" : "status-review"}`}>{done ? "Quitou tudo" : `${percentage}% pago`}</span></div>
        <PreapprovalBadge preapproval={offerByCustomer.get(row.customer_id)} />
        <div className="rc-tear" aria-hidden />
        <div className="rc-mid"><div><small>{row.paid} de {row.total} parcelas</small><span className="progress-line repurchase-progress" role="progressbar" aria-label={`${row.paid} de ${row.total} parcelas pagas`} aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}><span className="om-grow" style={{ width: `${percentage}%` }} /></span></div><strong>{formatCents(row.open_cents)}<small>em aberto</small></strong></div>
        {!phone && <p className="ob-quiet">Sem telefone válido. Confira o cadastro na ficha do cliente.</p>}
        <div className="rc-actions">{phone && <a className="ob-btn is-dark" href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" aria-label={`Abrir convite para ${row.full_name} no WhatsApp`}><MessageCircle size={16} aria-hidden /> Abrir convite no WhatsApp</a>}<Link className={`ob-btn${phone ? "" : " is-dark"}`} href={`/loja/solicitacoes/nova?cliente=${row.customer_id}`}>Nova solicitação</Link></div>
      </li>;
    })}</ul>}
    {!error && <ListPagination page={page} count={filtered.length} pageSize={pageSize} href={href} label="Páginas de clientes para nova compra" />}
  </div>;
}
