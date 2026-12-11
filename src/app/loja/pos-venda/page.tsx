import { ActionMenu } from "@/components/action-menu";
import { ModalAction } from "@/components/modal-action";
import { PageHeader } from "@/components/chronicle/page-header";
import { ModuleExportLink } from "@/components/module-export-link";
import { commercialFocusHref,commercialParams,commercialRange, commercialSearch, commercialUuid, commercialDate } from "@/lib/commercial-reporting";
import { CommercialFilters, CommercialPagination } from "@/components/commercial-reporting-filters";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { AFTERSALE_DEADLINES, AFTERSALE_KINDS, aftersaleFilters, nextOpticalStage } from "@/lib/store-modules";
import { StoreAftersaleForm } from "@/components/store-draft-forms";
import { ErrorNote } from "@/components/ui";
import { StoreToast } from "@/components/store/store-toast";
import { EmptyGuide } from "@/components/store/empty-guide";
import { formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import "./pos-venda.css";
import { StoreCrumb } from "@/components/store/store-crumb";

type Event = { id: string; sale_id: string; kind: string; scheduled_on: string | null; notes: string; created_at: string };
type Sale = { id: string; application_id: string; sale_amount_cents: number | string; status: string; created_at: string; protocol: string; description: string | null; customer_id: string; customer_name: string; aftersale_kind: string | null; scheduled_on: string | null; deadline_state: string };

function deadlineLabel(sale: Sale) {
  const label = sale.aftersale_kind ? AFTERSALE_DEADLINES[sale.deadline_state] : null;
  return label && sale.scheduled_on ? `${label} · ${formatDay(sale.scheduled_on)}` : label;
}

export default async function StoreAftersalesPage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  const { client, storeId, storeSegment, user, membership } = await requireStoreCan("pos_venda_ler");
  const canEdit = storeCan(membership, "pos_venda_editar");
  const canExport = storeCan(membership, "propostas_exportar");
  const optical = storeSegment === "otica";
  const params=commercialParams(await searchParams),range=commercialRange(params.pagina),historyRange=commercialRange(params.h_pagina);
  const { aftersale, deadline } = aftersaleFilters(params);
  const { data, error: pageError } = await client.rpc("store_aftersales_page", {
    p_page: range.page, p_query: commercialSearch(params.q), p_stage: ["active", "paid", "cancelled"].includes(params.filtro ?? "") ? params.filtro : "",
    p_from: commercialDate(params.de), p_until: commercialDate(params.ate), p_id: commercialUuid(params.venda), p_aftersale: aftersale, p_deadline: deadline,
  });
  const result = data as { items: Sale[]; total: number; focused: Sale | null } | null;
  const salesResult = { count: result?.total ?? 0, error: pageError };
  const sales = result?.items ?? [], selected = result?.focused ?? null;
  const choices = selected && !sales.some(sale => sale.id === selected.id) ? [selected, ...sales] : sales;
  let historyQuery=client.from("store_aftersale_events").select("id,sale_id,kind,scheduled_on,notes,created_at",{count:"exact"}).eq("store_id",storeId).eq("sale_id",selected?.id??"00000000-0000-0000-0000-000000000000").order("created_at",{ascending:false}).order("id",{ascending:false});
  if(params.h_filtro&&params.h_filtro in AFTERSALE_KINDS)historyQuery=historyQuery.eq("kind",params.h_filtro);
  if(params.h_q)historyQuery=historyQuery.ilike("notes",`%${commercialSearch(params.h_q)}%`);
  if(commercialDate(params.h_de))historyQuery=historyQuery.gte("created_at",`${params.h_de}T00:00:00-03:00`);
  if(commercialDate(params.h_ate))historyQuery=historyQuery.lt("created_at",`${new Date(new Date(`${params.h_ate}T12:00:00Z`).getTime()+86400000).toISOString().slice(0,10)}T00:00:00-03:00`);
  const eventsResult=selected?await historyQuery.range(historyRange.from,historyRange.to):{data:[],error:null,count:0};
  const latestKind = selected?.aftersale_kind ?? undefined;
  const nextOptical = selected && optical ? nextOpticalStage(latestKind) : null;
  const allowedOpticalKinds = nextOptical ? [nextOptical] : [];
  const events=(eventsResult.data??[]) as Event[];
  const error = pageError || !result || eventsResult.error;
  const stages = [{ key: "active", label: "Ativas" }, { key: "paid", label: "Quitadas" }, { key: "cancelled", label: "Canceladas" }] as const;
  const registerForm = canEdit && !error && choices.length > 0 && <StoreAftersaleForm key={`${storeId}:${user.id}:${selected?.id ?? "new"}`} choices={choices.map(sale => ({ id: sale.id, label: `${sale.customer_name} · ${sale.protocol} · ${sale.description ?? "Compra"}` }))} selectedId={selected?.id} allowedOpticalKinds={allowedOpticalKinds} requestKey={randomUUID()} today={todayInBrazil()} returnQuery={new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string")).toString()} />;
  return <div className="chronicle-page chronicle-queue store-list-page pv-page">
    <PageHeader title="Pós-venda"
      lead={<StoreCrumb parent="Mais ferramentas" href="/loja/modulos#mais-ferramentas">Pós-venda</StoreCrumb>}
      description={optical ? "Acompanhe laboratório, retirada, entrega e trocas de produtos." : "Acompanhe entrega, troca ou devolução dos produtos e serviços."}
      actions={<>
        {canExport && !pageError && <ActionMenu label="Mais opções" title="Pós-venda"><ModuleExportLink area="loja" module="pos-venda" params={params} label="Exportar compras (CSV)" /></ActionMenu>}
        {!selected && registerForm && <ModalAction label="Registrar evento" title="Selecionar venda e registrar evento"
          triggerClassName="chronicle-button pv-primary" defaultOpen={Boolean(params.erro)}>{registerForm}</ModalAction>}
      </>} />
    <StoreToast message={params.salvo ? "Evento registrado no histórico." : null} />
    {params.erro && <ErrorNote>Não foi possível registrar. Confira o evento, a data e a descrição e tente novamente.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível consultar as vendas ou o histórico.</ErrorNote>}
    {!error && params.venda && !selected && <ErrorNote>A venda escolhida não está disponível. Escolha outra na lista.</ErrorNote>}
    {selected && <section className="chronicle-widget scroll-mt-24" id="registrar" aria-labelledby="pv-selected-title">
      <div className="chronicle-widget-header"><div className="min-w-0 [overflow-wrap:anywhere]"><h2 id="pv-selected-title">{selected.customer_name} · {selected.protocol}</h2><p>{selected.description ?? "Compra"} · {formatCents(Number(selected.sale_amount_cents))}</p></div>
        <div className="pv-actions"><a className="chronicle-button" href="#historico">Ver histórico</a><a className="chronicle-button" href="#vendas">Escolher outra venda</a><Link className="chronicle-button" href={`/loja/solicitacoes/${selected.application_id}`}>Ver solicitação</Link></div></div>
      <p className="form-microcopy">{latestKind ? `Último evento registrado · ${AFTERSALE_KINDS[latestKind] ?? "Etapa registrada"}` : "Nenhum evento registrado para esta venda."}</p>
      {deadlineLabel(selected) && <p className="form-microcopy">{deadlineLabel(selected)}</p>}
      {nextOptical && <p className="form-microcopy">Próxima etapa de ótica · {AFTERSALE_KINDS[nextOptical]}</p>}
      {registerForm && <ModalAction key={events[0]?.id ?? selected.id} label="Registrar evento" subtitle={selected.customer_name} triggerClassName="chronicle-button pv-primary">{registerForm}</ModalAction>}
    </section>}
    <section className="chronicle-widget pv-filters scroll-mt-24" id="vendas"><div className="chronicle-widget-header"><div><h2>Vendas da loja</h2><p>{pageError ? "Consulta indisponível." : `${salesResult.count} vendas no filtro. Abra uma venda para registrar um evento ou consultar o histórico.`}</p></div></div>
      <CommercialFilters params={params} stages={{active:"Ativa",paid:"Quitada",cancelled:"Cancelada"}} extraKeys={["pv_etapa", "pv_prazo"]} extra={<>
        <label className="form-field">Situação do pós-venda<select name="pv_etapa" defaultValue={aftersale}><option value="">Todas</option><option value="no_event">Sem evento</option>{Object.entries(AFTERSALE_KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="form-field">Prazo do último evento em aberto<select name="pv_prazo" defaultValue={deadline}><option value="">Todos</option>{Object.entries(AFTERSALE_DEADLINES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      </>} />
    </section>
    {!error && !sales.length && <section className="queue-empty"><EmptyGuide title="Nenhuma venda neste filtro" text="As vendas concluídas aparecem aqui para registrar entregas e acompanhar o pós-venda." guide="pos-venda" /></section>}
    {!error && sales.length > 0 && <div className="grid min-w-0 gap-3">{stages.map((stage) => { const list = sales.filter((sale) => sale.status === stage.key); return list.length > 0 && <section key={stage.key} className="chronicle-widget pv-stage" aria-label={stage.label}>
      <div className="chronicle-widget-header"><h2>{stage.label}</h2><b className="pv-count">{list.length}</b></div>
      <ul className="pv-sales">{list.map(sale => <li key={sale.id}>
        <Link className="pv-sale" aria-current={selected?.id === sale.id ? "true" : undefined} href={`${commercialFocusHref("/loja/pos-venda",params,"venda",sale.id)}#registrar`}>
          <span className="pv-sale-details"><strong>{sale.customer_name} · {sale.protocol}</strong><small>{sale.description ?? "Compra"}</small>
            <small>{sale.aftersale_kind ? AFTERSALE_KINDS[sale.aftersale_kind] : "Sem evento"}{deadlineLabel(sale) && ` · ${deadlineLabel(sale)}`}</small></span>
          <strong>{formatCents(Number(sale.sale_amount_cents))}</strong><ChevronRight size={16} aria-hidden />
        </Link>
      </li>)}</ul>
    </section>; })}</div>}
    <CommercialPagination path="/loja/pos-venda" params={params} page={range.page} count={salesResult.count??0}/>
    {selected && <section className="chronicle-widget scroll-mt-24" id="historico">
      <div className="chronicle-widget-header"><div><h2>Histórico de {selected.protocol}</h2><p>{eventsResult.error ? "Histórico indisponível." : `${eventsResult.count ?? 0} evento(s) no filtro.`}</p></div><a className="chronicle-button" href="#registrar">Voltar à venda</a></div>
      <CommercialFilters params={params} prefix="h_" stages={AFTERSALE_KINDS}/>
      {!events.length && !error && <p className="queue-empty">Nenhum evento neste filtro. Ajuste os filtros ou volte à venda para registrar um evento.</p>}
      <ol className="pv-history">{events.map(event => <li key={event.id}><strong>{AFTERSALE_KINDS[event.kind] ?? event.kind}</strong><small>{formatDateTime(event.created_at)}{event.scheduled_on ? ` · agendado para ${event.scheduled_on.split("-").reverse().join("/")}` : ""}</small><span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{event.notes}</span></li>)}</ol>
      <CommercialPagination path="/loja/pos-venda" params={params} page={historyRange.page} count={eventsResult.count ?? 0} name="h_pagina"/>
    </section>}
    <p className="form-microcopy">Os eventos registram o atendimento. Dívida, estoque e repasse seguem os fluxos de origem.</p>
  </div>;
}
