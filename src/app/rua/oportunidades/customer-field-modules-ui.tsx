import Link from "next/link";
import { PendingSubmit } from "@/components/pending-submit";
import { saveOpportunity } from "@/app/actions/customer-field-modules";
import { FIELD_STAGES, type FieldModulePanel, type FieldOpportunity } from "@/lib/customer-field-modules-data";
export function FieldModuleNav(){return <nav aria-label="Comercial de rua" className="capp-form-row"><Link href="/rua/agenda" className="capp-button is-secondary">Agenda</Link><Link href="/rua/oportunidades" className="capp-button is-secondary">Oportunidades</Link><Link href="/rua/metas" className="capp-button is-secondary">Metas</Link><Link href="/rua/comissoes" className="capp-button is-secondary">Comissões</Link></nav>;}
export function FieldModuleFeedback({error,saved}:{error?:string;saved?:string}){return <>{error&&<p className="capp-toast is-bad" role="alert">Não foi possível salvar. Confira os dados e seu acesso à equipe. Tente novamente.</p>}{saved&&<p className="capp-toast is-good" role="status">Registro salvo.</p>}</>;}
export function OpportunityForm({panel,stores,item}:{panel:FieldModulePanel;stores:{slug:string;name:string}[];item?:FieldOpportunity}) {
 const prefix=item?.id??"new";
 return <form action={saveOpportunity} className="capp-form"><input type="hidden" name="id" value={item?.id??""}/>
 <label htmlFor={`${prefix}-name`}>Nome do contato</label><input id={`${prefix}-name`} name="full_name" required minLength={3} maxLength={120} defaultValue={item?.full_name}/>
 <label htmlFor={`${prefix}-phone`}>Celular com DDD</label><input id={`${prefix}-phone`} name="phone" type="tel" inputMode="tel" required maxLength={20} defaultValue={item?.phone}/>
 <label htmlFor={`${prefix}-interest`}>Interesse de compra</label><input id={`${prefix}-interest`} name="interest" required minLength={3} maxLength={200} defaultValue={item?.interest}/>
 <label htmlFor={`${prefix}-store`}>Loja parceira</label><select id={`${prefix}-store`} name="store_slug" required defaultValue={item?.store_slug??""}><option value="" disabled>Escolha a loja</option>{item&&!stores.some(s=>s.slug===item.store_slug)&&<option value={item.store_slug}>{item.store_slug} (indisponível)</option>}{stores.map(s=><option key={s.slug} value={s.slug}>{s.name}</option>)}</select>
 <label htmlFor={`${prefix}-owner`}>Responsável</label>{panel.me.kind==="coordinator"?<select id={`${prefix}-owner`} name="owner_id" defaultValue={item?.owner_id??panel.me.id}>{item&&!panel.members.some(m=>m.id===item.owner_id)&&<option value={item.owner_id} disabled>{item.owner_name} (fora da equipe ativa; reatribua)</option>}{panel.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>:<><input id={`${prefix}-owner`} value="Você" readOnly/><input type="hidden" name="owner_id" value={panel.me.id}/></>}
 <label htmlFor={`${prefix}-stage`}>Situação do contato</label><select id={`${prefix}-stage`} name="stage" defaultValue={item?.stage??"new"}>{Object.entries(FIELD_STAGES).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
 <label htmlFor={`${prefix}-return`}>Próximo retorno (opcional)</label><input id={`${prefix}-return`} name="return_on" type="date" min="2020-01-01" max="2099-12-31" defaultValue={item?.return_on??""}/>
 <label htmlFor={`${prefix}-notes`}>Notas comerciais (sem CPF ou documentos)</label><textarea id={`${prefix}-notes`} name="notes" rows={3} maxLength={2000} defaultValue={item?.notes}/>
 <PendingSubmit className="capp-button">{item?"Salvar alterações":"Cadastrar oportunidade"}</PendingSubmit></form>;
}
