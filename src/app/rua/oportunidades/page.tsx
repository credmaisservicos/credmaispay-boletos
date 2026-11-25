import { ActionMenu } from "@/components/action-menu";
import { ModalAction } from "@/components/modal-action";
import { ErrorNote } from "@/components/ui";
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
 if(!panel||!stores) return <section className="capp-card"><ErrorNote retry>Não foi possível carregar as oportunidades.</ErrorNote></section>;
 const rows=panel.focused&&!panel.opportunities.some(o=>o.id===panel.focused!.id)?[panel.focused,...panel.opportunities]:panel.opportunities;
 const columns=[{id:"new",title:"Novo contato",stages:["new"]},{id:"contacted",title:"Contato realizado",stages:["contacted"]},{id:"interested",title:"Tem interesse",stages:["interested"]},{id:"done",title:"Encerrados",stages:["closed","lost"]}];
 const returnTo = fieldHref("/rua/oportunidades", filters);
 const storeName=(slug:string)=>stores.find(s=>s.slug===slug)?.name??slug;
 return <div className="ob-page"><div className="ob-hello om-rise"><div><p>{panel.count} registro(s) · 25 por página</p><h1>Contatos</h1></div><div className="ob-acts">
   <ModalAction label="Cadastrar contato" title="Cadastrar contato" triggerClassName="ob-btn is-dark">
     {stores.length ? <OpportunityForm panel={panel} stores={stores} returnTo={returnTo} /> : <p className="capp-empty">Nenhuma loja parceira ativa disponível.</p>}
   </ModalAction>
   <ActionMenu label="Mais opções" title="Contatos">
     <ModuleExportLink area="rua" module="oportunidades" params={params} />
   </ActionMenu>
 </div></div>
 <FieldModuleFeedback error={params.erro} saved={params.salvo}/>
 <FieldAlertSummary alerts={panel.alerts}/><FieldListFilters filters={filters} panel={panel}/><FieldContactHistory filters={filters} panel={panel} path="/rua/oportunidades"/>
 <section aria-labelledby="carteira-title"><h2 id="carteira-title" className="sr-only">Contatos da equipe</h2>
 {rows.length===0?<section className="ob-card"><div className="rua-empty"><strong>Nenhuma oportunidade neste filtro</strong>Ajuste os filtros ou cadastre um contato.<Link href="/rua/oportunidades" className="ob-btn">Limpar filtros</Link></div></section>
 :<div className="rua-board">{columns.map(column=>{const items=rows.filter(item=>column.stages.includes(item.stage));return <section className="rua-col" key={column.id} aria-label={column.title}><header>{column.title}<span>{items.length}</span></header>
 {items.length===0&&<p className="rua-empty">Nenhum contato nesta etapa.</p>}
 {items.map(item=><article className="rua-item" key={item.id}><div><h3>{item.full_name}</h3><p>{item.interest} · {storeName(item.store_slug)}</p></div><p>{item.owner_name} · {FIELD_STAGES[item.stage]}{item.return_on?` · Retorno: ${item.return_on.split("-").reverse().join("/")}`:" · Sem retorno agendado"}</p>
 <a href={`tel:${item.phone}`} className="rua-link">Ligar: {item.phone}</a>
 {item.sale_status?<p className={`rua-pill ${item.sale_status==="cancelled"?"is-bad":"is-good"}`}>{item.sale_status==="cancelled"?"Venda vinculada cancelada":"Venda confirmada no sistema"}</p>:item.application_id?<p>Proposta vinculada; aguarda venda real.</p>:item.pre_application_id?<p>Ficha enviada à loja; aguarda proposta.</p>:item.owner_id===panel.me.id?<Link href={fieldHref(`/rua/oportunidades/${item.id}/ficha`, filters)} className="ob-btn is-dark">Preencher ficha com o cliente</Link>:<p>O responsável preenche a ficha com o cliente.</p>}
 {item.notes&&<p>{item.notes}</p>}<div className="rua-actions"><Link className="rua-link" href={`/rua/agenda?foco=${item.id}`}>Registrar contato</Link><Link className="rua-link" href={`${fieldHref('/rua/oportunidades',{...filters,focus:item.id,historyPage:1})}#historico`}>Histórico</Link></div>
 <ModalAction label="Editar ou reatribuir" title="Editar ou reatribuir oportunidade" triggerClassName="ob-btn"><OpportunityForm panel={panel} stores={stores} item={item} returnTo={returnTo}/></ModalAction></article>)}</section>;})}</div>}
 <FieldListPagination filters={filters} panel={panel} path="/rua/oportunidades"/></section></div>;
}
