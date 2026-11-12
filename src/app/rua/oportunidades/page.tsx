import { ModalAction } from "@/components/modal-action";
import { ModuleExportLink } from "@/components/module-export-link";
import Link from "next/link";
import { loadFieldModules, FIELD_STAGES } from "@/lib/customer-field-modules-data";
import { fieldHref } from "@/lib/commercial-alerts.mjs";
import { FieldAlertSummary } from "@/components/commercial-alerts";
import { FieldListFilters, FieldListPagination, FieldContactHistory } from "@/components/commercial-alerts-field";
import { FieldModuleFeedback, OpportunityForm } from "./customer-field-modules-ui";
export default async function Opportunities({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
 const params=await searchParams;
 const {panel,stores,filters}=await loadFieldModules(undefined,params);
 if(!panel||!stores) return <section className="capp-card"><p role="alert">Não foi possível carregar as oportunidades. Tente novamente.</p></section>;
 const rows=panel.focused&&!panel.opportunities.some(o=>o.id===panel.focused!.id)?[panel.focused,...panel.opportunities]:panel.opportunities;
 return <><h1 className="capp-title">Oportunidades</h1><p className="capp-muted">Registre contatos comerciais e encaminhe a ficha com autorização do cliente. A situação do contato não aprova crédito nem registra venda.</p><FieldModuleFeedback error={params.erro} saved={params.salvo}/>
 <ModuleExportLink area="rua" module="oportunidades" params={params}/><FieldAlertSummary alerts={panel.alerts}/><FieldListFilters filters={filters} panel={panel}/><FieldContactHistory filters={filters} panel={panel} path="/rua/oportunidades"/>
 <details className="capp-card"><summary className="disclosure-button">Cadastrar oportunidade</summary>{stores.length?<OpportunityForm panel={panel} stores={stores} returnTo={fieldHref("/rua/oportunidades",filters)}/>:<p className="capp-empty">Nenhuma loja parceira ativa disponível.</p>}</details>
 <section className="capp-section"><h2>Carteira acessível</h2><p className="capp-muted">{panel.count} registro(s) encontrados; 25 por página. A carteira permanece na equipe de origem.</p>
 {rows.length===0?<p className="capp-empty">Nenhuma oportunidade neste filtro. Ajuste a busca ou cadastre um contato acima.</p>:rows.map(item=><article className="capp-card" key={item.id}><h3>{item.full_name}</h3><p>{item.interest} · {stores.find(s=>s.slug===item.store_slug)?.name??item.store_slug}</p><p className="capp-muted">{item.owner_name} · {FIELD_STAGES[item.stage]}{item.return_on?` · Retorno: ${item.return_on.split("-").reverse().join("/")}`:" · Sem retorno agendado"}</p>
 <a href={`tel:${item.phone}`} className="row-subtle-link">Ligar: {item.phone}</a>
 {item.sale_status?<p className={`capp-pill ${item.sale_status==="cancelled"?"is-bad":"is-good"}`}>{item.sale_status==="cancelled"?"Venda vinculada cancelada":"Venda confirmada no sistema"}</p>:item.application_id?<p className="capp-muted">Proposta vinculada; aguarda venda real.</p>:item.pre_application_id?<p className="capp-muted">Ficha enviada à loja; aguarda proposta.</p>:item.owner_id===panel.me.id?<Link href={`/rua/oportunidades/${item.id}/ficha`} className="capp-button">Preencher ficha com o cliente</Link>:<p className="capp-muted">O responsável preenche a ficha com o cliente.</p>}
 {item.notes&&<p>{item.notes}</p>}<div className="field-row-links"><Link className="row-subtle-link" href={`/rua/agenda?foco=${item.id}`}>Registrar contato</Link><Link className="row-subtle-link" href={`${fieldHref('/rua/oportunidades',{...filters,focus:item.id,historyPage:1})}#historico`}>Histórico</Link></div>
 <ModalAction label="Editar ou reatribuir" title="Editar ou reatribuir oportunidade"><OpportunityForm panel={panel} stores={stores} item={item} returnTo={fieldHref("/rua/oportunidades",filters)}/></ModalAction></article>)}
 <FieldListPagination filters={filters} panel={panel} path="/rua/oportunidades"/></section></>;
}
