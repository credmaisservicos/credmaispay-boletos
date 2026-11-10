import { ModuleExportLink } from "@/components/module-export-link";
import { commercialFocusHref,commercialParams,commercialRange, commercialSearch, commercialUuid, commercialDate } from "@/lib/commercial-reporting";
import { CommercialFilters, CommercialPagination } from "@/components/commercial-reporting-filters";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireStoreCan } from "@/lib/store/context";
import { AFTERSALE_KINDS } from "@/lib/store-modules";
import { addStoreAftersale } from "@/app/actions/store-modules";
import { ErrorNote } from "@/components/ui";
import { PendingSubmit } from "@/components/pending-submit";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";

type Event = { id: string; sale_id: string; kind: string; scheduled_on: string | null; notes: string; created_at: string };
export default async function StoreAftersalesPage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  const { client, storeId } = await requireStoreCan("vender");
  const params=commercialParams(await searchParams),range=commercialRange(params.pagina),historyRange=commercialRange(params.h_pagina);
  let query=client.from("sales").select("id,application_id,sale_amount_cents,status,created_at,applications!inner(id,protocol,sale_description,customer_id)",{count:"exact"}).eq("store_id",storeId).order("created_at",{ascending:false}).order("id",{ascending:false});
  if(params.busca)query=query.ilike("applications.sale_description",`%${commercialSearch(params.busca)}%`);
  if(["active","paid","cancelled"].includes(params.estado??""))query=query.eq("status",params.estado!);
  if(commercialDate(params.de))query=query.gte("created_at",`${params.de}T00:00:00-03:00`);
  if(commercialDate(params.ate))query=query.lt("created_at",`${new Date(new Date(`${params.ate}T12:00:00Z`).getTime()+86400000).toISOString().slice(0,10)}T00:00:00-03:00`);
  const [salesResult,selectedResult]=await Promise.all([query.range(range.from,range.to),commercialUuid(params.venda)?client.from("sales").select("id,application_id,sale_amount_cents,status,created_at,applications!inner(id,protocol,sale_description,customer_id)").eq("store_id",storeId).eq("id",params.venda!).maybeSingle():Promise.resolve({data:null,error:null})]);
  type Sale={id:string;application_id:string;sale_amount_cents:number;status:string;created_at:string;applications:{id:string;protocol:string;sale_description:string;customer_id:string}|{id:string;protocol:string;sale_description:string;customer_id:string}[]};
  const sales=(salesResult.data??[]) as Sale[],selected=selectedResult.data as Sale|null;
  const choices=selected&&!sales.some(sale=>sale.id===selected.id)?[selected,...sales]:sales;
  const apps=new Map(choices.map(sale=>[sale.application_id,Array.isArray(sale.applications)?sale.applications[0]:sale.applications]));
  const { data: customerRows }=await selectByIds<{id:string;full_name:string}>(client,"customers","id,full_name",[...apps.values()].map(app=>app?.customer_id??""),"id",{store_id:storeId});
  const customerName=new Map(customerRows.map(row=>[row.id,row.full_name]));
  let historyQuery=client.from("store_aftersale_events").select("id,sale_id,kind,scheduled_on,notes,created_at",{count:"exact"}).eq("store_id",storeId).eq("sale_id",selected?.id??"00000000-0000-0000-0000-000000000000").order("created_at",{ascending:false}).order("id",{ascending:false});
  if(params.h_estado&&params.h_estado in AFTERSALE_KINDS)historyQuery=historyQuery.eq("kind",params.h_estado);
  if(params.h_busca)historyQuery=historyQuery.ilike("notes",`%${commercialSearch(params.h_busca)}%`);
  if(commercialDate(params.h_de))historyQuery=historyQuery.gte("created_at",`${params.h_de}T00:00:00-03:00`);
  if(commercialDate(params.h_ate))historyQuery=historyQuery.lt("created_at",`${new Date(new Date(`${params.h_ate}T12:00:00Z`).getTime()+86400000).toISOString().slice(0,10)}T00:00:00-03:00`);
  const eventsResult=selected?await historyQuery.range(historyRange.from,historyRange.to):{data:[],error:null,count:0};
  const events=(eventsResult.data??[]) as Event[];
  const error=salesResult.error||selectedResult.error||eventsResult.error;
  return <div className="page-content store-list-page"><div className="page-heading"><div><p className="eyebrow">Vendas</p><h1>Pós-venda</h1><p>Acompanhe entregas, trocas e devoluções com histórico preservado.</p></div><Link className="button-secondary" href="/loja/solicitacoes">Ver solicitações</Link></div>
    <div className="info-banner">Os registros abaixo são operacionais. Dívida, estoque e dinheiro só mudam pelos fluxos autorizados. Para cancelar uma venda ou devolver valores, abra a compra e encaminhe o pedido à CredMaisPay.</div>
    {params.salvo && <p className="info-banner" role="status">Evento registrado no histórico.</p>}
    {params.erro && <ErrorNote>Não foi possível registrar. Confira o evento, a data e a descrição e tente novamente.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível consultar as vendas ou o histórico.</ErrorNote>}
    {params.venda && !selected && <ErrorNote>A venda escolhida não está disponível nesta lista.</ErrorNote>}
    {!error && !!choices.length && <section className="panel mb-4" id="registrar"><div className="panel-header"><h2>Registrar evento</h2></div><form action={addStoreAftersale} className="form-grid p-4 pt-0">
      <input type="hidden" name="request_key" value={randomUUID()} /><label className="form-field form-field-wide">Venda<select name="sale_id" required defaultValue={selected?.id ?? ""}><option value="">Selecione a venda</option>{choices.map(sale => <option key={sale.id} value={sale.id}>{apps.get(sale.application_id)?.protocol ?? sale.id.slice(0, 8)} · {apps.get(sale.application_id)?.sale_description ?? "Compra"}</option>)}</select></label>
      <label className="form-field">Evento<select name="kind" defaultValue="delivery_scheduled">{Object.entries(AFTERSALE_KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="form-field">Data agendada (obrigatória para agendamento)<input name="scheduled_on" type="date" min={todayInBrazil()} /></label>
      <label className="form-field form-field-wide">Descrição<textarea name="notes" rows={3} minLength={3} maxLength={1000} required placeholder="Descreva o combinado ou o resultado do atendimento." /></label>
      <div className="inline-actions form-field-wide"><PendingSubmit className="button-primary">Registrar no histórico</PendingSubmit></div>
    </form></section>}
    {!error && !choices.length && <section className="panel mb-4"><div className="panel-header"><div><h2>Nenhuma venda disponível</h2><p>As vendas da loja aparecerão aqui para acompanhar a entrega e o atendimento.</p></div></div></section>}
    <ModuleExportLink area="loja" module="pos-venda" params={params} label="Exportar compras (CSV)" /><section className="panel"><div className="panel-header"><div><h2>Vendas da loja</h2><p>{salesResult.count??0} vendas no filtro. Selecione uma venda para consultar todo o histórico paginado.</p></div></div><CommercialFilters params={params} stages={{active:"Ativa",paid:"Quitada",cancelled:"Cancelada"}}/><div className="complete-card-list p-4 pt-0">{!error && sales.map(sale => <article className="detail-card" key={sale.id}>
      <h3>{apps.get(sale.application_id)?.sale_description ?? "Compra"}</h3><p>{customerName.get(apps.get(sale.application_id)?.customer_id??"")?`${customerName.get(apps.get(sale.application_id)?.customer_id??"")} · `:""}{apps.get(sale.application_id)?.protocol} · {formatCents(Number(sale.sale_amount_cents))} · {sale.status === "cancelled" ? "Cancelada" : sale.status === "paid" ? "Quitada" : "Ativa"}</p>
      <div className="inline-actions"><Link className="button-primary" href={`${commercialFocusHref("/loja/pos-venda",params,"venda",sale.id)}#registrar`}>Registrar evento</Link><Link className="button-secondary" href={`/loja/solicitacoes/${sale.application_id}`}>Abrir compra / pedir cancelamento</Link></div>
    </article>)}</div><CommercialPagination path="/loja/pos-venda" params={params} page={range.page} count={salesResult.count??0}/></section>
    {selected&&<section className="panel mt-4"><div className="panel-header"><div><h2>Histórico de {apps.get(selected.application_id)?.protocol}</h2><p>{eventsResult.count??0} evento(s). Inclui registros antigos desta venda.</p></div></div><CommercialFilters params={params} prefix="h_" stages={AFTERSALE_KINDS}/><div className="p-4">{!events.length&&!error&&<p>Nenhum evento neste filtro.</p>}<ol>{events.map(event=><li key={event.id}><strong>{AFTERSALE_KINDS[event.kind]}</strong> · {formatDateTime(event.created_at)}{event.scheduled_on?` · agendado para ${event.scheduled_on.split("-").reverse().join("/")}`:""}<p className="whitespace-pre-wrap">{event.notes}</p></li>)}</ol></div><CommercialPagination path="/loja/pos-venda" params={params} page={historyRange.page} count={eventsResult.count??0} name="h_pagina"/></section>}
  </div>;
}
