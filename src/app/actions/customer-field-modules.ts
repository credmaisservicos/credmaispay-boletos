"use server";
import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { parseMoneyCents } from "@/lib/ui/money";
import { boundedInteger, validMonth } from "@/lib/customer-field-modules.mjs";
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const uuid = (value: string) => z.uuid().safeParse(value).success;
const validDate = (value: string) => !value || (/^20\d{2}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value);
export async function sendRenegotiation(form: FormData) {
 const token = await customerToken();
 if (!token) redirect("/cliente");
 const sale=text(form,"sale_id"), entry=parseMoneyCents(text(form,"entry")), count=boundedInteger(text(form,"count"),1,48), expected=boundedInteger(text(form,"total"),1,99999999999);
 if (!uuid(sale) || !Number.isSafeInteger(entry) || entry<0 || count===null || expected===null || text(form,"confirm")!=="yes") redirect("/cliente/negociar?erro=invalid");
 const result=await customerRpc<{request_id?:string;error?:string}>("customer_renegotiation",{p_token:token,p_sale_id:sale,p_entry:entry,p_count:count,p_capacity:0,p_submit:true,p_expected_total:expected});
 if (!result?.request_id || !uuid(result.request_id)) redirect(`/cliente/negociar?erro=${result?.error==="changed"?"changed":"envio"}`);
 revalidatePath("/cliente/atendimento");
 redirect(`/cliente/atendimento?enviado=1#pedidos`);
}
export async function saveOpportunity(form: FormData) {
 const {client,user}=await requireRole(["field_agent"]);
 const id=text(form,"id"),owner=text(form,"owner_id")||user.id,name=text(form,"full_name"),phone=text(form,"phone").replace(/\D/g,""),store=text(form,"store_slug"),interest=text(form,"interest"),stage=text(form,"stage"),date=text(form,"return_on"),notes=text(form,"notes");
 if ((id&&!uuid(id))||!uuid(owner)||name.length<3||name.length>120||!/^\d{10,11}$/.test(phone)||!store||interest.length<3||interest.length>200||!["new","contacted","interested","closed","lost"].includes(stage)||!validDate(date)||notes.length>2000) redirect("/rua/oportunidades?erro=dados");
 const {error}=await client.rpc("field_save_opportunity",{p_id:id||null,p_owner:owner,p_name:name,p_phone:phone,p_store:store,p_interest:interest,p_stage:stage,p_return:date||null,p_notes:notes});
 if(error) redirect("/rua/oportunidades?erro=salvar");
 for(const path of ["/rua/agenda","/rua/oportunidades","/rua/metas"]) revalidatePath(path);
 redirect("/rua/oportunidades?salvo=1");
}
export async function logFieldContact(form: FormData) {
 const {client}=await requireRole(["field_agent"]);
 const id=text(form,"id"),kind=text(form,"kind"),result=text(form,"result"),date=text(form,"return_on");
 if(!uuid(id)||!["visit","call","message"].includes(kind)||result.length<3||result.length>500||!validDate(date)) redirect("/rua/agenda?erro=dados");
 const {error}=await client.rpc("field_log_contact",{p_id:id,p_kind:kind,p_result:result,p_return:date||null});
 if(error) redirect("/rua/agenda?erro=salvar");
 for(const path of ["/rua/agenda","/rua/oportunidades","/rua/metas"]) revalidatePath(path);
 redirect("/rua/agenda?salvo=1");
}
export async function saveFieldGoal(form: FormData) {
 const {client}=await requireRole(["field_agent"]);
 const seller=text(form,"seller_id"),month=text(form,"month"),visits=boundedInteger(text(form,"visits"),0,100000),opportunities=boundedInteger(text(form,"opportunities"),0,100000),conversions=boundedInteger(text(form,"conversions"),0,100000);
 if(!uuid(seller)||!validMonth(month)||visits===null||opportunities===null||conversions===null) redirect("/rua/metas?erro=dados");
 const {error}=await client.rpc("field_save_goal",{p_seller:seller,p_month:`${month}-01`,p_visits:visits,p_opportunities:opportunities,p_conversions:conversions});
 if(error) redirect("/rua/metas?erro=salvar");
 revalidatePath("/rua/metas");redirect(`/rua/metas?mes=${month}&salvo=1`);
}
export async function submitOpportunityForm(form: FormData) {
 const {client}=await requireRole(["field_agent"]);
 const id=text(form,"id"),cpf=text(form,"cpf").replace(/\D/g,""),consent=text(form,"consent")==="yes";
 if(!uuid(id)) redirect("/rua/oportunidades?erro=dados");
 if(!/^\d{11}$/.test(cpf)||!consent) redirect(`/rua/oportunidades/${id}/ficha?erro=dados`);
 const token=randomBytes(32).toString("base64url");
 const {data,error}=await client.rpc("field_opportunity_submit",{p_id:id,p_cpf:cpf,p_consent:consent,p_hash:createHash("sha256").update(token).digest("hex")});
 if(error||!data?.id) redirect(`/rua/oportunidades/${id}/ficha?erro=${data?.error==="already_sent"?"enviada":"salvar"}`);
 revalidatePath("/rua");revalidatePath("/rua/oportunidades");
 redirect(`/rua/nova?ok=${encodeURIComponent(text(form,"first_name"))}&loja=${encodeURIComponent(data.store_name??"")}&fotos=${token}`);
}
