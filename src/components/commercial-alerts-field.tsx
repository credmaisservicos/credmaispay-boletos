import Link from "next/link";
import { ListPagination } from "@/components/list-pagination";
import { fieldHref, type fieldFilters } from "@/lib/commercial-alerts.mjs";
import { FIELD_STAGES, type FieldModulePanel } from "@/lib/customer-field-modules-data";
import { formatDateTime } from "@/lib/ui/labels";
type Filters=ReturnType<typeof fieldFilters>;

export function FieldListFilters({filters,panel}:{filters:Filters;panel:FieldModulePanel}) {
 const members=new Map([...panel.members,...panel.goals.map(g=>({id:g.seller_id,name:g.name}))].map(m=>[m.id,m]));
 return <details className="capp-card" open={Boolean(filters.q||filters.stage||filters.owner||filters.notice||filters.until)}><summary className="disclosure-button">Filtrar contatos</summary><form method="get" className="capp-form" role="search"><label htmlFor="field-query">Buscar nome, celular ou interesse</label><input id="field-query" name="q" type="search" maxLength={120} defaultValue={filters.q}/><label htmlFor="field-stage">Situação</label><select id="field-stage" name="etapa" defaultValue={filters.stage}><option value="">Todas</option>{Object.entries(FIELD_STAGES).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select><label htmlFor="field-owner">Responsável</label><select id="field-owner" name="responsavel" defaultValue={filters.owner}><option value="">Todos os acessíveis</option>{[...members.values()].map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select><label htmlFor="field-notice">Aviso</label><select id="field-notice" name="retorno" defaultValue={filters.notice}><option value="">Todos</option><option value="overdue">Retorno vencido</option><option value="today">Retorno hoje</option><option value="uncontacted">Sem contato registrado</option></select><label htmlFor="field-until">Retorno até</label><input type="date" name="ate" id="field-until" defaultValue={filters.until}/><button className="capp-button" type="submit">Aplicar filtros</button></form></details>;
}

export function FieldListPagination({filters,panel,path}:{filters:Filters;panel:FieldModulePanel;path:string}) {
 return <ListPagination page={filters.page} count={panel.count} pageSize={25} href={page=>fieldHref(path,{...filters,focus:"",historyPage:1},page)}/>;
}

export function FieldContactHistory({filters,panel,path}:{filters:Filters;panel:FieldModulePanel;path:string}) {
 if(!filters.focus)return null;
 if(!panel.focused)return <p className="capp-toast is-bad" role="alert">Oportunidade indisponível para seu acesso.</p>;
 return <section className="capp-card" id="historico"><h2>Histórico de {panel.focused.full_name}</h2><Link className="capp-back" href={fieldHref(path,{...filters,focus:"",historyPage:1})}>Fechar histórico</Link>{panel.history.length===0?<p className="capp-muted">Nenhum contato nesta página.</p>:panel.history.map(e=><p key={e.id}><strong>{e.kind==="visit"?"Visita":e.kind==="call"?"Ligação":"Mensagem"}</strong> · {formatDateTime(e.created_at)}<br/>{e.result}</p>)}<ListPagination label="Páginas do histórico de contatos" page={filters.historyPage} count={panel.history_count} pageSize={20} href={page=>`${fieldHref(path,{...filters,historyPage:page})}#historico`}/></section>;
}
