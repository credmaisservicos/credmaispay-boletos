import Link from "next/link";
import { MessageCircle, Sparkles } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { SegmentBar } from "@/components/charts";
import { ListPagination } from "@/components/list-pagination";
import { PreapprovalBadge, type Preapproval } from "@/components/store/preapproval-badge";
import { requireStoreCan } from "@/lib/store/context";
import { storeContactPhone, storeListPage, storeQueryText } from "@/lib/store/list-filters";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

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
  return <div className="page-content store-list-page store-complete store-repurchase">
    <div className="page-heading"><div><p className="eyebrow">Vendas</p><h1>Prontos para nova compra</h1><p>Clientes sem atraso e com pelo menos metade das parcelas pagas. Uma nova compra continua sujeita à análise da CredMaisPay.</p></div><div className="inline-actions"><Link className="button-secondary" href="/loja/clientes">Ver clientes</Link><Link className="button-primary" href="/loja/solicitacoes/nova">Nova solicitação</Link></div></div>
    {!error && (() => { const paidOff = all.filter((row) => row.paid >= row.total).length; return <div className="repurchase-band">
      <section className="forms-hero"><small>Prontos para nova compra</small><strong>{all.length}</strong><span>cliente(s) sem atraso e com metade paga</span><b>{formatCents(all.reduce((sum, row) => sum + row.open_cents, 0))} ainda em aberto</b></section>
      <section className="panel p-4"><SegmentBar title="Situação do carnê" caption="Quem quitou tende a aceitar uma nova compra." parts={[
        { label: "Quitaram tudo", value: paidOff, display: String(paidOff), color: "var(--chart-2)" },
        { label: "Ainda pagando", value: all.length - paidOff, display: String(all.length - paidOff), color: "var(--chart-1)" },
      ]} /></section>
    </div>; })()}
    <section className="panel"><form method="get" className="store-filter-grid complete-filters">
      <label className="store-filter-field">Buscar cliente<input name="q" type="search" defaultValue={q} maxLength={100} placeholder="Nome ou telefone…" /></label>
      <label className="store-filter-field">Pagamento<select name="filtro" defaultValue={status}><option value="">Todos os elegíveis</option><option value="quitados">Quitaram tudo</option><option value="pagando">Ainda pagando</option></select></label>
      <label className="store-filter-field">Ordenação<select name="ordem" defaultValue={order}><option value="pagos">Maior percentual pago</option><option value="recentes">Compra mais recente</option><option value="nome">Nome</option></select></label>
      <div className="inline-actions"><button className="button-secondary" type="submit">Aplicar filtros</button>{(q || status || order !== "pagos") && <Link className="button-secondary" href="/loja/recompra">Limpar filtros</Link>}</div>
    </form>{!error && <p className="store-result-summary" role="status">{filtered.length} cliente(s) no filtro, de {all.length} retornado(s). O serviço retorna até 300 candidatos por vez.</p>}</section>
    {error && <ErrorNote retry>Não foi possível consultar os clientes elegíveis.</ErrorNote>}
    {offersError && <ErrorNote retry>As ofertas de crédito não puderam ser conferidas. Nenhuma oferta foi presumida.</ErrorNote>}
    {!error && !rows.length && <div className="empty-state"><Sparkles size={22} aria-hidden /><p>{q || status ? "Nenhum cliente corresponde aos filtros." : "Ainda não há clientes elegíveis conforme as regras atuais."}</p><Link className="button-secondary" href={q || status ? "/loja/recompra" : "/loja/clientes"}>{q || status ? "Limpar filtros" : "Ver clientes"}</Link></div>}
    {!error && rows.length > 0 && <div className="overflow-x-auto"><table className="data-table store-cards">
      <thead><tr><th>Cliente</th><th>Pagamento</th><th className="is-money">Em aberto</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
      <tbody>{rows.map(row => {
        const phone = storeContactPhone(row.phone ?? ""), done = row.paid >= row.total, percentage = Math.min(100, Math.max(0, Math.round(row.paid / Math.max(1, row.total) * 100)));
        const message = `Olá, ${row.full_name.split(" ")[0]}! Aqui é da ${storeName}. Obrigado por pagar seu crediário em dia! Temos novidades na loja. Quer conhecer as opções de compra no carnê? Uma nova proposta depende de análise.`;
        return <tr key={row.customer_id}>
          <td><Link href={`/loja/clientes/${row.customer_id}`} className="row-title">{row.full_name}</Link><small>{row.purchases} compra(s) · última em {formatDateTime(row.last_sale_at)}{row.phone ? ` · ${row.phone}` : ""}</small><PreapprovalBadge preapproval={offerByCustomer.get(row.customer_id)} /></td>
          <td data-label="Pagamento"><span className={`status-pill ${done ? "status-approved" : "status-review"}`}>{done ? "Quitou tudo" : `${percentage}% pago`}</span><small>{row.paid} de {row.total} parcelas</small><span className="progress-line repurchase-progress" role="progressbar" aria-label={`${row.paid} de ${row.total} parcelas pagas`} aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${percentage}%` }} /></span></td>
          <td data-label="Em aberto" className="is-money">{formatCents(row.open_cents)}</td>
          <td className="text-right"><div className="inline-actions">{phone ? <a className="icon-action" href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" aria-label={`Chamar ${row.full_name} no WhatsApp`} title="Chamar no WhatsApp"><MessageCircle size={17} aria-hidden /></a> : <small>Sem telefone válido</small>}<Link className="button-secondary" href={`/loja/solicitacoes/nova?cliente=${row.customer_id}`}>Nova solicitação</Link></div></td>
        </tr>;
      })}</tbody>
    </table></div>}
    {!error && <ListPagination page={page} count={filtered.length} pageSize={pageSize} href={href} label="Páginas de clientes para nova compra" />}
  </div>;
}
