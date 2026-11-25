"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";
export async function manageApplicationRecord(data:FormData) {
  const context=await getAccessContext(); const membership=context?.membership;
  if(!membership?.active || !(storeCan(membership,"propostas_complementar") || (membership.role==="operator" && operatorCan(membership.operator_role,"credit")))) redirect("/acesso-negado");
  const operator=membership.role==="operator";
  const id=String(data.get("id")??""), operation=String(data.get("operation")??"");
  const base=operator?"/operador/solicitacoes":"/loja/solicitacoes";
  if(!z.uuid().safeParse(id).success || !["duplicate","archive","restore","discard","recover"].includes(operation) || (operator && ["duplicate","discard","recover"].includes(operation))) redirect("/acesso-negado");
  const {data:newId,error}=await context!.client.rpc("manage_application_record",{p_id:id,p_action:operation});
  if(error || !newId) redirect(`${base}/${id}?erro=gestao`);
  revalidatePath("/loja/solicitacoes"); revalidatePath("/operador/solicitacoes"); revalidatePath(`${base}/${id}`);
  redirect(operation==="duplicate" ? `/loja/solicitacoes/nova?retomar=${newId}` : operation==="discard" ? `${base}?filtro=descartados` : `${base}/${id}?gestao=1`);
}
/** Store bulk "Descartar rascunhos selecionados": same RPC and rules as the single discard (drafts never sent), one by one. */
export async function discardApplicationDrafts(data:FormData) {
  const context=await getAccessContext(); const membership=context?.membership;
  if(!membership?.active || !["store_admin","store_staff"].includes(membership.role) || !storeCan(membership,"propostas_complementar")) redirect("/acesso-negado");
  const ids=[...new Set(data.getAll("ids").map(String).filter((id)=>z.uuid().safeParse(id).success))].slice(0,50);
  if(!ids.length) redirect("/loja/solicitacoes?lote=vazio");
  let done=0;
  for(const id of ids){ const {error}=await context!.client.rpc("manage_application_record",{p_id:id,p_action:"discard"}); if(!error) done++; }
  revalidatePath("/loja/solicitacoes");
  redirect(`/loja/solicitacoes?filtro=descartados&lote=${done}-${ids.length-done}`);
}
