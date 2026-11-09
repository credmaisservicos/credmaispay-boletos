import Link from "next/link";
import { loadFieldModules, FIELD_STAGES } from "@/lib/customer-field-modules-data";
import { formatDateTime } from "@/lib/ui/labels";
import { FieldModuleNav, FieldModuleFeedback, OpportunityForm } from "./customer-field-modules-ui";
export default async function Opportunities({searchParams}:{searchParams:Promise<{erro?:string;salvo?:string}>}){
 const [{panel,stores},params]=await Promise.all([loadFieldModules(),searchParams]);
 if(!panel||!stores) return <section className="capp-card"><p role="alert">Não foi possível carregar as oportunidades. Tente novamente.</p></section>;
 return <><h1 className="capp-title">Oportunidades</h1><FieldModuleNav/><p className="capp-muted">Registre contatos comerciais e encaminhe a ficha com autorização do cliente. A situação do contato não aprova crédito nem registra venda.</p><FieldModuleFeedback error={params.erro} saved={params.salvo}/>
 <details className="capp-card"><summary className="disclosure-button">Cadastrar oportunidade</summary>{stores.length?<OpportunityForm panel={panel} stores={stores}/>:<p className="capp-empty">Nenhuma loja parceira ativa disponível.</p>}</details>
 <section className="capp-section"><h2>Carteira acessível</h2><p className="capp-muted">Até 200 registros, com retornos mais próximos primeiro. A carteira permanece na equipe de origem quando um vendedor muda de equipe.</p>
 {panel.opportunities.length===0?<p className="capp-empty">Nenhuma oportunidade ainda. Cadastre seu primeiro contato acima.</p>:panel.opportunities.map(item=><article className="capp-card" key={item.id}><h3>{item.full_name}</h3><p>{item.interest} · {stores.find(s=>s.slug===item.store_slug)?.name??item.store_slug}</p><p className="capp-muted">{item.owner_name} · {FIELD_STAGES[item.stage]}{item.return_on?` · Retorno: ${item.return_on.split("-").reverse().join("/")}`:" · Sem retorno agendado"}</p>
 <a href={`tel:${item.phone}`} className="capp-button is-secondary">Ligar: {item.phone}</a>
 {item.sale_status?<p className={`capp-pill ${item.sale_status==="cancelled"?"is-bad":"is-good"}`}>{item.sale_status==="cancelled"?"Venda vinculada cancelada":"Venda confirmada no sistema"}</p>:item.application_id?<p className="capp-muted">Proposta vinculada; aguarda venda real.</p>:item.pre_application_id?<p className="capp-muted">Ficha enviada à loja; aguarda proposta.</p>:item.owner_id===panel.me.id?<Link href={`/rua/oportunidades/${item.id}/ficha`} className="capp-button">Preencher ficha com o cliente</Link>:<p className="capp-muted">O responsável preenche a ficha com o cliente.</p>}
 {item.notes&&<p>{item.notes}</p>}<details><summary className="disclosure-button">Editar ou reatribuir</summary><OpportunityForm panel={panel} stores={stores} item={item}/></details>
 <details><summary className="disclosure-button">Histórico de contatos ({item.contacts.length})</summary>{item.contacts.length===0?<p className="capp-muted">Nenhum contato registrado.</p>:item.contacts.map(e=><p key={e.id}><strong>{e.kind==="visit"?"Visita":e.kind==="call"?"Ligação":"Mensagem"}</strong> · {formatDateTime(e.created_at)}<br/>{e.result}</p>)}</details><Link href={`/rua/agenda#${item.id}`} className="capp-back">Registrar contato na agenda</Link></article>)}
 </section></>;
}
