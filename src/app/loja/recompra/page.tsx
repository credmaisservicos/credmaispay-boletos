import Link from "next/link";
import { MessageCircle, Sparkles } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { PreapprovalBadge, type Preapproval } from "@/components/store/preapproval-badge";
import { requireStoreCan } from "@/lib/store/context";
import { storeContactPhone, storeListPage, storeQueryText } from "@/lib/store/list-filters";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

type Candidate = { customer_id: string; full_name: string; phone: string; purchases: number; paid: number; total: number; open_cents: number; last_sale_at: string };
type Params = { q?: string; situacao?: string; ordem?: string; pagina?: string };
const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");

export default async function StoreRepurchasePage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, storeName } = await requireStoreCan("vender");
  const params = await searchParams;
  const q = storeQueryText(params.q), status = ["quitados", "pagando"].includes(params.situacao ?? "") ? params.situacao! : "";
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
  const href = (next: number) => `/loja/recompra?${new URLSearchParams({ q, situacao: status, ordem: order, pagina: String(next) })}`;
  return <div className="page-content store-list-page store-complete store-repurchase">
    <div className="page-heading"><div><p className="eyebrow">Vendas</p><h1>Clientes para nova compra</h1><p>Clientes sem atraso e com pelo menos metade das parcelas pagas. Uma nova compra continua sujeita à análise da CredMaisPay.</p></div><div className="inline-actions"><Link className="button-secondary" href="/loja/clientes">Ver clientes</Link><Link className="button-primary" href="/loja/solicitacoes/nova">Nova solicitação</Link></div></div>
    <section className="panel"><form method="get" className="store-filter-grid complete-filters">
      <label className="store-filter-field">Buscar cliente<input name="q" type="search" defaultValue={q} maxLength={100} placeholder="Nome ou telefone…" /></label>
      <label className="store-filter-field">Pagamento<select name="situacao" defaultValue={status}><option value="">Todos os elegíveis</option><option value="quitados">Quitaram tudo</option><option value="pagando">Ainda pagando</option></select></label>
      <label className="store-filter-field">Ordenação<select name="ordem" defaultValue={order}><option value="pagos">Maior percentual pago</option><option value="recentes">Compra mais recente</option><option value="nome">Nome</option></select></label>
      <div className="inline-actions"><button className="button-secondary" type="submit">Aplicar filtros</button>{(q || status || order !== "pagos") && <Link className="button-secondary" href="/loja/recompra">Limpar filtros</Link>}</div>
    </form>{!error && <p className="store-result-summary" role="status">{filtered.length} cliente(s) no filtro, de {all.length} retornado(s). O serviço retorna até 300 candidatos por vez.</p>}</section>
    {error && <ErrorNote retry>Não foi possível consultar os clientes elegíveis.</ErrorNote>}
    {offersError && <ErrorNote retry>As ofertas de crédito não puderam ser conferidas. Nenhuma oferta foi presumida.</ErrorNote>}
    {!error && !rows.length && <div className="empty-state"><Sparkles size={22} aria-hidden /><p>{q || status ? "Nenhum cliente corresponde aos filtros." : "Ainda não há clientes elegíveis conforme as regras atuais."}</p><Link className="button-secondary" href={q || status ? "/loja/recompra" : "/loja/clientes"}>{q || status ? "Limpar filtros" : "Ver clientes"}</Link></div>}
    <div className="complete-card-list">{!error && rows.map(row => {
      const phone = storeContactPhone(row.phone ?? ""), done = row.paid >= row.total, percentage = Math.min(100, Math.max(0, Math.round(row.paid / Math.max(1, row.total) * 100)));
      const message = `Olá, ${row.full_name.split(" ")[0]}! Aqui é da ${storeName}. Obrigado por pagar seu crediário em dia! Temos novidades na loja. Quer conhecer as opções de compra no carnê? Uma nova proposta depende de análise.`;
      return <section key={row.customer_id} className="detail-card complete-card"><div className="complete-card-heading"><div><h2>{row.full_name}</h2><p>{row.purchases} compra(s) · última compra em {formatDateTime(row.last_sale_at)}</p></div><div className="inline-actions"><PreapprovalBadge preapproval={offerByCustomer.get(row.customer_id)} /><span className={`status-pill ${done ? "status-approved" : "status-review"}`}>{done ? "Quitou tudo" : `${percentage}% pago`}</span></div></div>
        <dl className="complete-facts"><div><dt>Parcelas pagas</dt><dd>{row.paid} de {row.total}</dd></div><div><dt>Valor em aberto</dt><dd>{formatCents(row.open_cents)}</dd></div><div><dt>Telefone</dt><dd>{row.phone || "Não informado"}</dd></div></dl>
        <div className="progress-line" role="progressbar" aria-label="Parcelas pagas" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${percentage}%` }} /></div>
        <div className="inline-actions">{phone ? <a className="button-primary" href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden />Chamar no WhatsApp</a> : <p className="form-microcopy">Cadastre um telefone válido na ficha do cliente para abrir o WhatsApp.</p>}<Link className="button-secondary" href={`/loja/solicitacoes/nova?cliente=${row.customer_id}`}>Nova solicitação</Link><Link className="button-secondary" href={`/loja/clientes/${row.customer_id}`}>Ver cliente</Link></div>
      </section>;
    })}</div>
    {!error && <ListPagination page={page} count={filtered.length} pageSize={pageSize} href={href} label="Páginas de clientes para nova compra" />}
  </div>;
}
