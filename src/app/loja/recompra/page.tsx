import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { TableScroll } from "@/components/ui/data-table";
import { Download, MessageCircle } from "lucide-react";
import { PageHeader } from "@/components/chronicle/page-header";
import { ActionMenu } from "@/components/action-menu";
import "./recompra.css";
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
  return <div className="chronicle-page chronicle-queue store-list-page repurchase-module">
    <PageHeader title="Recompra" lead={<StoreCrumb parent="Clientes" href="/loja/clientes">Recompra</StoreCrumb>}
      description="Convide clientes sem atraso e com pelo menos metade das parcelas pagas para voltar à loja."
      actions={canExport && !error && <a className="chronicle-button" href={`/loja/recompra/exportar?${query}&unidade=${encodeURIComponent(storeId)}`}><Download size={16} aria-hidden /> Exportar CSV</a>} />
    {params.salvo === "contato" && <p className="info-banner" role="status">Contato registrado.</p>}
    {params.erro === "contato" && <ErrorNote>Não foi possível registrar o contato. Confira os dados e sua permissão.</ErrorNote>}
    {params.erro === "convite" && <ErrorNote>O convite está indisponível. Confira a unidade ativa e se o cliente ainda autorizou os convites no WhatsApp.</ErrorNote>}
    <dl className="chronicle-widget queue-summary" aria-label="Resumo dos candidatos carregados antes dos filtros">
      <div><dt>Candidatos carregados</dt><dd>{error ? "—" : all.length}</dd></div>
      <div><dt>Quitaram tudo</dt><dd>{error ? "—" : paidOff}</dd></div>
      <div><dt>Saldo em aberto</dt><dd>{error ? "—" : formatCents(all.reduce((sum, row) => sum + row.open_cents, 0))}</dd></div>
    </dl>
    <section className="queue-workspace" aria-label="Clientes elegíveis">
      <ListToolbar action="/loja/recompra" label="Buscar candidatos à recompra" hidden={{ filtro: status }}
        search={{ name: "q", value: q, maxLength: 100, placeholder: "Nome ou telefone", id: "rc-q" }}
        sort={{ name: "ordem", value: order, options: [{ value: "pagos", label: "Percentual pago" }, { value: "recentes", label: "Compra recente" }, { value: "nome", label: "Nome" }] }}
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
    {error && <ErrorNote retry>Não foi possível consultar os clientes elegíveis.</ErrorNote>}
    {offersError && <ErrorNote retry>Não foi possível conferir o crédito pré-aprovado. Atualize antes de informar uma oferta de crédito.</ErrorNote>}
    {!error && !rows.length && <div className="queue-empty">{q || status || contact
      ? <EmptyGuide title="Nenhum cliente neste filtro" text="Tente outro nome ou telefone, ou limpe os filtros acima." guide="nova-compra" />
      : <EmptyGuide title="Nenhum cliente elegível agora" text="A lista é atualizada conforme os clientes pagam as parcelas." guide="nova-compra" />}</div>}
    {!error && rows.length > 0 && <TableScroll className="queue-records" label="Clientes elegíveis à recompra"><table className="queue-table data-table store-cards" role="table" aria-label="Clientes elegíveis à recompra">
      <thead className="store-card-table-head" role="rowgroup"><tr role="row">
        <th scope="col" role="columnheader">Cliente</th><th scope="col" role="columnheader">Parcelas pagas</th><th scope="col" role="columnheader">Em aberto</th><th scope="col" role="columnheader">Contato</th><th scope="col" role="columnheader"><span className="screen-reader-only">Ações</span></th>
      </tr></thead>
      <tbody role="rowgroup">{rows.map(row => {
        const phone = storeContactPhone(row.phone ?? "");
        const done = row.paid >= row.total;
        const percentage = Math.min(100, Math.max(0, Math.round(row.paid / Math.max(1, row.total) * 100)));
        return <tr key={row.customer_id} role="row">
          <td role="cell"><Link href={`/loja/clientes/${row.customer_id}`} className="row-title">{row.full_name}</Link><small>{row.purchases} {row.purchases === 1 ? "compra" : "compras"} · última em {formatDateTime(row.last_sale_at)}</small>
            <PreapprovalBadge preapproval={offerByCustomer.get(row.customer_id)} />
          </td>
          <td role="cell" data-label="Parcelas pagas"><div className="repurchase-paid">
            <span>{row.paid} de {row.total}</span>
            {done && <span className="status-pill status-approved">Quitou tudo</span>}
            <span className="progress-line repurchase-progress" role="progressbar" aria-label={`${row.paid} de ${row.total} parcelas pagas`} aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${percentage}%` }} /></span>
          </div></td>
          <td role="cell" data-label="Em aberto"><strong className="repurchase-amount">{formatCents(row.open_cents)}</strong></td>
          <td role="cell" data-label="Contato">{row.contacted_at ? <>Registrado<small>{formatDateTime(row.contacted_at)}</small></> : "Pendente"}
            {!phone && <small>Sem telefone válido no cadastro</small>}
          </td>
          <td role="cell">{(phone || (canMark && !row.contacted_at)) && <ActionMenu label={`Ações de ${row.full_name}`} title={row.full_name}>
            {phone && (row.whatsapp_invite_available === true ? <form action={openRepurchaseInvitation}>
              <input type="hidden" name="customer_id" value={row.customer_id} /><input type="hidden" name="unidade" value={storeId} />{returnFields}
              <PendingSubmit className="chronicle-button" pendingLabel="Conferindo autorização…" aria-label={`Abrir convite para ${row.full_name} no WhatsApp`}><MessageCircle size={16} aria-hidden /> Abrir convite no WhatsApp</PendingSubmit>
            </form> : <a className="chronicle-button" href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer" aria-label={`Abrir conversa com ${row.full_name} no WhatsApp`}><MessageCircle size={16} aria-hidden /> Abrir conversa no WhatsApp</a>)}
            {canMark && !row.contacted_at && <form action={markRepurchaseContacted}>
              <input type="hidden" name="customer_id" value={row.customer_id} />{returnFields}
              <PendingSubmit className="chronicle-button" pendingLabel="Registrando…">Marcar como contatado</PendingSubmit>
            </form>}
          </ActionMenu>}</td>
        </tr>;
      })}</tbody>
    </table></TableScroll>}
    {!error && <ListPagination page={page} count={filtered.length} pageSize={pageSize} href={href} label="Páginas de clientes para nova compra" />}
    </section>
  </div>;
}
