import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";
import { auditedCsvResponse } from "@/lib/csv";
import { isExportModule, moduleExportFilters, moduleExportTable, type ExportArea } from "@/lib/module-exports";

const failure = (message: string,status: number) => new Response(message,{status,headers:{"Cache-Control":"no-store","Content-Type":"text/plain; charset=utf-8"}});
export async function handleModuleExport(area: ExportArea, request: Request) {
  const params=new URL(request.url).searchParams,moduleName=params.get("modulo")??"";
  if(!isExportModule(area,moduleName))return failure("Módulo de exportação inválido.",400);
  const context=await getAccessContext();
  const member=context?.membership;
  if(!context||!member?.active)return failure("Acesso negado.",403);
  if(area==="operador"&&(member.role!=="operator"||!operatorCan(member.operator_role??"admin",moduleName==="prospeccao"?"admin":"finance")))return failure("Acesso negado.",403);
  if(area==="loja"){
    if(!["store_admin","store_staff"].includes(member.role)||!member.store_id||!storeCan(member,"vender"))return failure("Acesso negado.",403);
    const blocked=await context.client.rpc("store_billing_block",{p_store_id:member.store_id});
    if(blocked.error||typeof blocked.data!=="boolean")return failure("Não foi possível confirmar o acesso da loja. Tente novamente.",503);
    if(blocked.data===true)return failure("Regularize a mensalidade para exportar.",403);
  }
  if(area==="rua"&&member.role!=="field_agent")return failure("Acesso negado.",403);
  const input:Record<string,string>={};for(const key of new Set(params.keys()))if(params.getAll(key).length===1)input[key]=params.get(key)!;
  const {data,error}=await context.client.rpc("module_export",{p_module:`${area}_${moduleName}`,p_filters:moduleExportFilters(area,moduleName,input)});
  if(error)return failure(error.code==="54000"?"O filtro supera 5.000 linhas. Reduza o período ou a busca e exporte novamente; nenhum arquivo parcial foi gerado.":error.code==="42501"?"Acesso negado.":error.code==="22023"||error.code==="22007"||error.code==="22008"?"Confira os filtros e o período antes de exportar.":"Não foi possível gerar o arquivo. Tente novamente.",error.code==="54000"?413:error.code==="42501"?403:error.code?.startsWith("22")?400:500);
  if(!data||!Array.isArray(data.rows)||!Number.isSafeInteger(data.count)||data.count<0||data.count>5000||data.rows.length!==data.count)return failure("Não foi possível confirmar a exportação completa. Tente novamente.",500);
  try{const table=moduleExportTable(area,moduleName,data.rows);return auditedCsvResponse(context.client,request,`${area}/modulos/${moduleName}`,`${area}-${moduleName}.csv`,table.header,table.rows);}catch{return failure("Não foi possível formatar os dados do arquivo. Tente novamente.",500);}
}
