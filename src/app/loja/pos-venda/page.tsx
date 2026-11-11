import { ModuleExportLink } from "@/components/module-export-link";
import { commercialFocusHref,commercialParams,commercialRange, commercialSearch, commercialUuid, commercialDate } from "@/lib/commercial-reporting";
import { CommercialFilters, CommercialPagination } from "@/components/commercial-reporting-filters";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireStoreCan } from "@/lib/store/context";
import { AFTERSALE_KINDS } from "@/lib/store-modules";
import { StoreAftersaleForm } from "@/components/store-draft-forms";
import { ErrorNote } from "@/components/ui";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";

type Event = { id: string; sale_id: string; kind: string; scheduled_on: string | null; notes: string; created_at: string };
export default async function StoreAftersalesPage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  const { client, storeId, user } = await requireStoreCan("vender");
  const params=commercialParams(await searchParams),range=commercialRange(params.pagina),historyRange=commercialRange(params.h_pagina);
  type Sale = { id: string; application_id: string; sale_amount_cents: number | string; status: string; created_at: string; protocol: string; description: string | null; customer_id: string; customer_name: string };
  const { data, error: pageError } = await client.rpc("store_aftersales_page", {
    p_page: range.page, p_query: commercialSearch(params.q), p_stage: ["active", "paid", "cancelled"].includes(params.filtro ?? "") ? params.filtro : "",
    p_from: commercialDate(params.de), p_until: commercialDate(params.ate), p_id: commercialUuid(params.venda),
  });
  const result = data as { items: Sale[]; total: number; focused: Sale | null } | null;
  const salesResult = { count: result?.total ?? 0, error: pageError };
  const sales = result?.items ?? [], selected = result?.focused ?? null;
  const choices = selected && !sales.some(sale => sale.id === selected.id) ? [selected, ...sales] : sales;
  const apps = new Map(choices.map(sale => [sale.application_id, { protocol: sale.protocol, sale_description: sale.description, customer_id: sale.customer_id }]));
  const customerName = new Map(choices.map(sale => [sale.customer_id, sale.customer_name]));
  let historyQuery=client.from("store_aftersale_events").select("id,sale_id,kind,scheduled_on,notes,created_at",{count:"exact"}).eq("store_id",storeId).eq("sale_id",selected?.id??"00000000-0000-0000-0000-000000000000").order("created_at",{ascending:false}).order("id",{ascending:false});
  if(params.h_filtro&&params.h_filtro in AFTERSALE_KINDS)historyQuery=historyQuery.eq("kind",params.h_filtro);
  if(params.h_q)historyQuery=historyQuery.ilike("notes",`%${commercialSearch(params.h_q)}%`);
  if(commercialDate(params.h_de))historyQuery=historyQuery.gte("created_at",`${params.h_de}T00:00:00-03:00`);
  if(commercialDate(params.h_ate))historyQuery=historyQuery.lt("created_at",`${new Date(new Date(`${params.h_ate}T12:00:00Z`).getTime()+86400000).toISOString().slice(0,10)}T00:00:00-03:00`);
  const eventsResult=selected?await historyQuery.range(historyRange.from,historyRange.to):{data:[],error:null,count:0};
  const events=(eventsResult.data??[]) as Event[];
  const error = pageError || !result || eventsResult.error;
  return <div className="page-content store-list-page"><div className="page-heading"><div><p className="eyebrow">Vendas</p><h1>Pós-venda</h1><p>Registre entregas, trocas e atendimentos. Os registros não mudam dívida, estoque nem dinheiro: para cancelar ou devolver valores, abra a compra e peça à CredMaisPay.</p></div></div>
    {params.salvo && <p className="info-banner" role="status">Evento registrado no histórico.</p>}
    {params.erro && <ErrorNote>Não foi possível registrar. Confira o evento, a data e a descrição e tente novamente.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível consultar as vendas ou o histórico.</ErrorNote>}
    {params.venda && !selected && <ErrorNote>A venda escolhida não está disponível nesta lista.</ErrorNote>}
    {!error && !!choices.length && <details className="panel mb-4" id="registrar" open={Boolean(selected || params.erro)}><summary className="cursor-pointer disclosure-button"><h2 className="inline">Registrar evento</h2></summary><StoreAftersaleForm key={`${storeId}:${user.id}:${selected?.id ?? "new"}`} choices={choices.map(sale => ({ id: sale.id, label: `${sale.customer_name} · ${sale.protocol} · ${sale.description ?? "Compra"}` }))} selectedId={selected?.id} requestKey={randomUUID()} today={todayInBrazil()} returnQuery={new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string")).toString()} /></details>}
    {!error && !choices.length && <section className="panel mb-4"><div className="panel-header"><div><h2>Nenhuma venda disponível</h2><p>As vendas da loja aparecerão aqui para acompanhar a entrega e o atendimento.</p></div></div></section>}
    {!error && sales.length > 0 && <ul className="quote-facts">{([["active", "Ativas", "Acompanhe a entrega"], ["paid", "Quitadas", "Boa hora para nova compra"], ["cancelled", "Canceladas", "Só consulta"]] as const).map(([status, label, note]) => <li key={status}><small>{label} (nesta página)</small><strong>{sales.filter((sale) => sale.status === status).length}</strong><span>{note}</span></li>)}</ul>}
    <ModuleExportLink area="loja" module="pos-venda" params={params} label="Exportar compras (CSV)" /><section className="panel"><div className="panel-header"><div><h2>Vendas da loja</h2><p>{salesResult.count??0} vendas no filtro. Selecione uma venda para consultar todo o histórico paginado.</p></div></div><CommercialFilters params={params} stages={{active:"Ativa",paid:"Quitada",cancelled:"Cancelada"}}/>{!error && sales.length > 0 && <div className="overflow-x-auto"><table className="data-table store-cards">
      <thead><tr><th>Compra</th><th>Cliente</th><th className="is-money">Valor</th><th>Situação</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
      <tbody>{sales.map(sale => { const app = apps.get(sale.application_id); return <tr key={sale.id}>
        <td><Link href={`/loja/solicitacoes/${sale.application_id}`} className="row-title" aria-label={`Abrir compra ${app?.protocol ?? ""}`}>{app?.sale_description ?? "Compra"}</Link><small>{app?.protocol}</small></td>
        <td data-label="Cliente">{customerName.get(app?.customer_id ?? "") ?? "—"}</td>
        <td data-label="Valor" className="is-money">{formatCents(Number(sale.sale_amount_cents))}</td>
        <td data-label="Situação"><span className={`status-pill ${sale.status === "cancelled" ? "status-rejected" : sale.status === "paid" ? "status-approved" : "status-review"}`}>{sale.status === "cancelled" ? "Cancelada" : sale.status === "paid" ? "Quitada" : "Ativa"}</span></td>
        <td className="text-right"><Link className="button-secondary" href={`${commercialFocusHref("/loja/pos-venda",params,"venda",sale.id)}#registrar`}>Registrar evento</Link></td>
      </tr>; })}</tbody>
    </table></div>}<CommercialPagination path="/loja/pos-venda" params={params} page={range.page} count={salesResult.count??0}/></section>
    {selected&&<section className="panel mt-4"><div className="panel-header"><div><h2>Histórico de {apps.get(selected.application_id)?.protocol}</h2><p>{eventsResult.count??0} evento(s). Inclui registros antigos desta venda.</p></div></div><CommercialFilters params={params} prefix="h_" stages={AFTERSALE_KINDS}/><div className="p-4">{!events.length&&!error&&<p>Nenhum evento neste filtro.</p>}<ol className="timeline">{events.map(event=><li key={event.id}><strong>{AFTERSALE_KINDS[event.kind]}</strong><small>{formatDateTime(event.created_at)}{event.scheduled_on?` · agendado para ${event.scheduled_on.split("-").reverse().join("/")}`:""}</small><span className="whitespace-pre-wrap">{event.notes}</span></li>)}</ol></div><CommercialPagination path="/loja/pos-venda" params={params} page={historyRange.page} count={eventsResult.count??0} name="h_pagina"/></section>}
  </div>;
}
