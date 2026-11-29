import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { MessageCircle } from "lucide-react";
import "./recompra.css";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import { PreapprovalBadge, type Preapproval } from "@/components/store/preapproval-badge";
import { requireStoreCan } from "@/lib/store/context";
import { storeContactPhone, storeListPage } from "@/lib/store/list-filters";
import { storeCan } from "@/lib/store/permissions";
import { repurchaseFilters, repurchaseQuery, repurchaseRows, type RepurchaseCandidate } from "@/lib/store/repurchase";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { StoreCrumb } from "@/components/store/store-crumb";
import { PendingSubmit } from "@/components/pending-submit";
import { markRepurchaseContacted, openRepurchaseInvitation } from "./actions";

type Params = { q?: string; filtro?: string; ordem?: string; contato?: string; pagina?: string; erro?: string; salvo?: string };

export default async function StoreRepurchasePage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, storeId, membership } = await requireStoreCan("clientes_ler");
  const params = await searchParams;
  const filters = repurchaseFilters(params);
  const { q, status, order, contact } = filters;
  const canMark = storeCan(membership, "clientes_editar");
  const canExport = storeCan(membership, "clientes_exportar");
  const { data, error: listError } = await client.rpc("store_repurchase_list");
  const error = listError || !Array.isArray(data);
  const all = (Array.isArray(data) ? data as RepurchaseCandidate[] : []).map(row => ({ ...row, paid: Number(row.paid), total: Number(row.total), purchases: Number(row.purchases), open_cents: Number(row.open_cents) }));
  const filtered = repurchaseRows(all, filters);
  const pageSize = 25, page = Math.min(storeListPage(params.pagina), Math.max(1, Math.ceil(filtered.length / pageSize)));
  const rows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const { data: offers, error: offersError } = rows.length ? await client.rpc("store_customer_preapprovals", { p_customer_ids: rows.map(row => row.customer_id) }) : { data: [], error: null };
  const offerByCustomer = new Map(((offers ?? []) as (Preapproval & { customer_id: string })[]).map(row => [row.customer_id, row]));
  const query = repurchaseQuery(filters);
  const returnFields = Array.from(query).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />);
  const href = (next: number) => `/loja/recompra?${query}&pagina=${next}`;
  const paidOff = all.filter((row) => row.paid >= row.total).length;
  return <div className="page-content store-list-page ob-page rc-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Clientes" href="/loja/clientes">Recompra</StoreCrumb><h1>Recompra</h1><p>Convide clientes sem atraso e com pelo menos metade das parcelas pagas para voltar à loja.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/simulador">Simular parcelas</Link>
      {canExport && !error && <a className="ob-btn" href={`/loja/recompra/exportar?${query}&unidade=${encodeURIComponent(storeId)}`}>Exportar resultados (CSV)</a>}</div></header>
    {params.salvo === "contato" && <p className="info-banner" role="status">Contato registrado.</p>}
    {params.erro === "contato" && <ErrorNote>Não foi possível registrar o contato. Confira os dados e sua permissão.</ErrorNote>}
    {params.erro === "convite" && <ErrorNote>O convite está indisponível. Confira a unidade ativa e se o cliente ainda autorizou os convites no WhatsApp.</ErrorNote>}
    <section className="ob-card ob-dark">
      <ListToolbar action="/loja/recompra" label="Buscar candidatos à recompra" hidden={{ filtro: status }}
        search={{ name: "q", value: q, maxLength: 100, placeholder: "Nome ou telefone", id: "rc-q" }}
        sort={{ name: "ordem", value: order, options: [{ value: "pagos", label: "Maior percentual pago" }, { value: "recentes", label: "Compra mais recente" }, { value: "nome", label: "Nome" }] }}
        filterCount={contact ? 1 : 0}
        filters={<label htmlFor="rc-c">Contato<select id="rc-c" name="contato" defaultValue={contact}><option value="">Todos</option><option value="pendente">Sem contato registrado</option><option value="registrado">Contato registrado</option></select></label>}
        active={[
          ...(q ? [{ label: `Busca: ${q}`, removeHref: `/loja/recompra?${new URLSearchParams([...query].filter(([key]) => key !== "q"))}` }] : []),
          ...(contact ? [{ label: contact === "pendente" ? "Sem contato registrado" : "Contato registrado", removeHref: `/loja/recompra?${new URLSearchParams([...query].filter(([key]) => key !== "contato"))}` }] : []),
        ]}
        clearHref={q || status || contact || order !== "pagos" ? "/loja/recompra" : undefined}
        tabs={[["", "Todos os elegíveis"], ["quitados", "Quitaram tudo"], ["pagando", "Ainda pagando"]].map(([value, label]) => {
          const next = new URLSearchParams([...query].filter(([key]) => key !== "filtro"));
          if (value) next.set("filtro", value);
          return { label, href: next.size ? `/loja/recompra?${next}` : "/loja/recompra", current: status === value };
        })} tabsLabel="Pagamento" />
      {!error && <p className="store-result-summary" role="status">{filtered.length} de {all.length} clientes na lista. O serviço retorna até 300 candidatos.</p>}
    </section>
    <dl className="ob-card rc-kpis" aria-label="Resumo dos candidatos carregados antes dos filtros">
      <div><dt>Candidatos carregados</dt><dd>{error ? "—" : <CountUp value={all.length} />}</dd></div>
      <div><dt>Quitaram tudo</dt><dd>{error ? "—" : paidOff}</dd></div>
      <div><dt>Saldo em aberto</dt><dd>{error ? "—" : formatCents(all.reduce((sum, row) => sum + row.open_cents, 0))}</dd></div>
    </dl>
    {error && <ErrorNote retry>Não foi possível consultar os clientes elegíveis.</ErrorNote>}
    {offersError && <ErrorNote retry>Não foi possível conferir o crédito pré-aprovado. Atualize antes de informar uma oferta de crédito.</ErrorNote>}
    {!error && !rows.length && <section className="ob-card">{q || status || contact
      ? <EmptyGuide title="Nenhum cliente neste filtro" text="Tente outro nome ou telefone, ou limpe os filtros acima." guide="nova-compra" />
      : <EmptyGuide title="Nenhum cliente elegível agora" text="A lista é atualizada conforme os clientes pagam as parcelas." guide="nova-compra">
        <Link className="ob-btn" href="/loja/clientes?filtro=recorrentes">Ver clientes recorrentes</Link>
        <Link className="ob-btn" href="/loja/pos-venda">Abrir pós-venda</Link>
      </EmptyGuide>}</section>}
    {!error && rows.length > 0 && <ul className="rc-grid om-stagger">{rows.map(row => {
      const phone = storeContactPhone(row.phone ?? ""), done = row.paid >= row.total, percentage = Math.min(100, Math.max(0, Math.round(row.paid / Math.max(1, row.total) * 100)));
      return <li key={row.customer_id} className="ob-card rc-coupon om-lift">
        <div className="rc-top"><div><Link href={`/loja/clientes/${row.customer_id}`} className="row-title">{row.full_name}</Link><small>{row.purchases} compra(s) · última em {formatDateTime(row.last_sale_at)}</small></div>{done && <span className="status-pill status-approved">Quitou tudo</span>}</div>
        <PreapprovalBadge preapproval={offerByCustomer.get(row.customer_id)} />
        <div className="rc-tear" aria-hidden />
        <div className="rc-mid"><div><small>{row.paid} de {row.total} parcelas</small><span className="progress-line repurchase-progress" role="progressbar" aria-label={`${row.paid} de ${row.total} parcelas pagas`} aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}><span className="om-grow" style={{ width: `${percentage}%` }} /></span></div><strong>{formatCents(row.open_cents)}<small>em aberto</small></strong></div>
        {!phone && <p className="ob-quiet">Sem telefone válido. Confira o cadastro na ficha do cliente.</p>}
        {row.contacted_at && <p className="ob-quiet">Contato registrado em {formatDateTime(row.contacted_at)}.</p>}
        <div className="rc-actions">
          {phone && (row.whatsapp_invite_available === true ? <form action={openRepurchaseInvitation}>
            <input type="hidden" name="customer_id" value={row.customer_id} /><input type="hidden" name="unidade" value={storeId} />{returnFields}
            <PendingSubmit className="ob-btn is-dark" pendingLabel="Conferindo autorização…" aria-label={`Abrir convite para ${row.full_name} no WhatsApp`}><MessageCircle size={16} aria-hidden /> Abrir convite no WhatsApp</PendingSubmit>
          </form> : <a className="ob-btn" href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer" aria-label={`Abrir conversa com ${row.full_name} no WhatsApp`}><MessageCircle size={16} aria-hidden /> Abrir conversa no WhatsApp</a>)}
          <Link className={`ob-btn${row.whatsapp_invite_available === true ? "" : " is-dark"}`} href={`/loja/solicitacoes/nova?cliente=${row.customer_id}`}>Nova solicitação</Link>
        </div>
        {canMark && !row.contacted_at && <form action={markRepurchaseContacted} className="rc-actions">
          <input type="hidden" name="customer_id" value={row.customer_id} />{returnFields}
          <PendingSubmit className="ob-btn" pendingLabel="Registrando…">Marcar como contatado</PendingSubmit>
        </form>}
      </li>;
    })}</ul>}
    {!error && <ListPagination page={page} count={filtered.length} pageSize={pageSize} href={href} label="Páginas de clientes para nova compra" />}
  </div>;
}
