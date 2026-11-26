import "server-only";
import { requireRole } from "@/lib/auth/access";
import { fieldFilters } from "@/lib/commercial-alerts.mjs";
import { validMonth } from "@/lib/customer-field-modules.mjs";
export type FieldOpportunity={id:string;owner_id:string;owner_name:string;full_name:string;phone:string;store_slug:string;interest:string;stage:string;return_on:string|null;notes:string;pre_application_id:string|null;application_id:string|null;sale_status:string|null;contacts:{id:string;kind:string;result:string;created_at:string}[]};
export type FieldGoal={seller_id:string;name:string;visits:number;opportunities:number;conversions:number;actual_visits:number;actual_opportunities:number;actual_conversions:number;overdue:number};
export type FieldModulePanel={me:{id:string;kind:"coordinator"|"seller"};today:string;members:{id:string;name:string}[];opportunities:FieldOpportunity[];goals:FieldGoal[];count:number;focused:FieldOpportunity|null;history_count:number;history:FieldOpportunity["contacts"];alerts:{overdue:number;today:number;uncontacted:number}};
export const FIELD_STAGES:Record<string,string>={new:"Novo contato",contacted:"Contato realizado",interested:"Tem interesse",closed:"Contato concluído",lost:"Sem interesse"};
export async function loadFieldModules(requestedMonth?:string, params:Record<string,unknown>={}, agenda=false){
 const {client}=await requireRole(["field_agent"]);
 const current=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit"}).format(new Date());
 const month=validMonth(requestedMonth??"")?requestedMonth!:current;
 const filters=fieldFilters(params);
 const [{data,error},{data:stores,error:storeError}]=await Promise.all([client.rpc("field_commercial_page",{p_month:`${month}-01`,p_page:filters.page,p_query:filters.q,p_stage:filters.stage,p_owner:filters.owner,p_notice:filters.notice,p_until:filters.until||null,p_agenda:agenda,p_focus:filters.focus||null,p_history_page:filters.historyPage}),client.rpc("field_store_list")]);
 return {month,filters,panel:!error&&data?data as FieldModulePanel:null,stores:!storeError&&Array.isArray(stores)?stores as {slug:string;name:string;segment?:string|null}[]:null};
}
