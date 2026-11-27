"use server";
import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { fieldReceiptCookie } from "@/lib/security/field-receipt.mjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { buyerCompanyFieldsFromForm, parseBuyerCompany } from "@/lib/billing/buyer-company";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { parseMoneyCents } from "@/lib/ui/money";
import { boundedInteger, validMonth } from "@/lib/customer-field-modules.mjs";
import { fieldFilters, fieldHref } from "@/lib/commercial-alerts.mjs";
export type FieldFormState = { message?: string; values?: Record<string, string> };
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const uuid = (value: string) => z.uuid().safeParse(value).success;
const validDate = (value: string) => !value || (/^20\d{2}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value);
const submittedValues = (form: FormData, names: string[]) => Object.fromEntries(names.map(name => [name, String(form.get(name) ?? "")]));
function fieldSavedHref(form: FormData, path: "/rua/oportunidades" | "/rua/agenda") {
 let destination = path as string;
 try {
  const url = new URL(text(form, "return_to"), "https://field.invalid");
  if (url.origin === "https://field.invalid" && url.pathname === path) destination = fieldHref(path, fieldFilters(Object.fromEntries(url.searchParams)));
 } catch { /* A malformed return location falls back to this module. */ }
 return `${destination}${destination.includes("?") ? "&" : "?"}salvo=1`;
}
export async function sendRenegotiation(form: FormData) {
 const token = await customerToken();
 if (!token) redirect("/cliente");
 const sale=text(form,"sale_id"), entry=parseMoneyCents(text(form,"entry")), count=boundedInteger(text(form,"count"),1,48), expected=boundedInteger(text(form,"total"),1,99999999999);
 if (!uuid(sale) || !Number.isSafeInteger(entry) || entry<0 || count===null || expected===null || text(form,"confirm")!=="yes") redirect("/cliente/negociar?erro=invalid");
 const result=await customerRpc<{request_id?:string;error?:string}>("customer_renegotiation",{p_token:token,p_sale_id:sale,p_entry:entry,p_count:count,p_capacity:0,p_submit:true,p_expected_total:expected});
 if (!result?.request_id || !uuid(result.request_id)) redirect(`/cliente/negociar?erro=${result?.error==="changed"?"changed":"envio"}`);
 revalidatePath("/cliente/atendimento");
 redirect(`/cliente/atendimento?enviado=1&pedido=${encodeURIComponent(result.request_id)}#confirmacao`);
}
export async function saveOpportunity(_previous: FieldFormState, form: FormData): Promise<FieldFormState> {
 const {client,user}=await requireRole(["field_agent"]);
 const values = submittedValues(form, ["id", "owner_id", "full_name", "phone", "store_slug", "interest", "stage", "return_on", "notes"]);
 const id=text(form,"id"),owner=text(form,"owner_id")||user.id,name=text(form,"full_name"),phone=text(form,"phone").replace(/\D/g,""),store=text(form,"store_slug"),interest=text(form,"interest"),stage=text(form,"stage"),date=text(form,"return_on"),notes=text(form,"notes");
 if ((id&&!uuid(id))||!uuid(owner)||name.length<3||name.length>120||!/^\d{10,11}$/.test(phone)||!store||interest.length<3||interest.length>200||!["new","contacted","interested","closed","lost"].includes(stage)||!validDate(date)||notes.length>2000) return { message: "Confira o nome, celular com DDD, loja, responsável e os demais campos.", values };
 try {
  const {error}=await client.rpc("field_save_opportunity",{p_id:id||null,p_owner:owner,p_name:name,p_phone:phone,p_store:store,p_interest:interest,p_stage:stage,p_return:date||null,p_notes:notes});
  if(error) return { message: "Não foi possível salvar. Confira seu acesso à equipe e tente novamente.", values };
 } catch { return { message: "Não foi possível salvar agora. Seus dados foram mantidos; tente novamente.", values }; }
 for(const path of ["/rua/agenda","/rua/oportunidades","/rua/metas"]) revalidatePath(path);
 redirect(fieldSavedHref(form, "/rua/oportunidades"));
}
export async function logFieldContact(_previous: FieldFormState, form: FormData): Promise<FieldFormState> {
 const {client}=await requireRole(["field_agent"]);
 const values = submittedValues(form, ["id", "kind", "result", "return_on"]);
 const id=text(form,"id"),kind=text(form,"kind"),result=text(form,"result"),date=text(form,"return_on");
 if(!uuid(id)||!["visit","call","message"].includes(kind)||result.length<3||result.length>500||!validDate(date)) return { message: "Confira o tipo, o resultado do contato (3 a 500 caracteres) e a data de retorno.", values };
 try {
  const {error}=await client.rpc("field_log_contact",{p_id:id,p_kind:kind,p_result:result,p_return:date||null});
  if(error) return { message: "Não foi possível salvar o contato. Confira seu acesso à equipe e tente novamente.", values };
 } catch { return { message: "Não foi possível salvar agora. Seu relato foi mantido; tente novamente.", values }; }
 for(const path of ["/rua/agenda","/rua/oportunidades","/rua/metas"]) revalidatePath(path);
 redirect(fieldSavedHref(form, "/rua/agenda"));
}
export async function saveFieldGoal(_previous: FieldFormState, form: FormData): Promise<FieldFormState> {
 const {client}=await requireRole(["field_agent"]);
 const values = submittedValues(form, ["seller_id", "month", "visits", "opportunities", "conversions", "sales_target", "max_delinquency"]);
 const seller=text(form,"seller_id"),month=text(form,"month"),visits=boundedInteger(text(form,"visits"),0,100000),opportunities=boundedInteger(text(form,"opportunities"),0,100000),conversions=boundedInteger(text(form,"conversions"),0,100000);
 if(!uuid(seller)||!validMonth(month)||visits===null||opportunities===null||conversions===null) return { message: "Confira o vendedor, o mês e as metas inteiras entre 0 e 100.000.", values };
 const salesTarget = values.sales_target ? parseMoneyCents(values.sales_target) : 0;
 const delinquency = values.max_delinquency ? parseMoneyCents(values.max_delinquency) : null;
 if (!Number.isSafeInteger(salesTarget) || salesTarget < 0) return { message: "Informe um valor de vendas válido em reais.", values };
 if (delinquency !== null && (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(values.max_delinquency) || !Number.isInteger(delinquency) || delinquency > 10000)) {
  return { message: "Informe uma inadimplência máxima de 0% a 100%, com até duas casas decimais.", values };
 }
 try {
  const {error}=await client.rpc("field_save_goal_targets",{p_seller:seller,p_month:`${month}-01`,p_visits:visits,p_opportunities:opportunities,p_conversions:conversions,
   p_sales_target_cents:salesTarget || null,p_max_delinquency_bps:delinquency});
  if(error) return { message: "Não foi possível salvar as metas. Confira seu acesso à equipe e tente novamente.", values };
 } catch { return { message: "Não foi possível salvar agora. Suas metas foram mantidas; tente novamente.", values }; }
 revalidatePath("/rua/metas");redirect(`/rua/metas?mes=${month}&salvo=1`);
}
export async function submitOpportunityForm(_previous: FieldFormState, form: FormData): Promise<FieldFormState> {
  const { client, user } = await requireRole(["field_agent"]);
  const id = text(form, "id");
  if (!uuid(id)) redirect("/rua/oportunidades?erro=dados");
  const buyerFields = buyerCompanyFieldsFromForm(form);
  const values = {
    cpf: text(form, "cpf").slice(0, 14), consent: text(form, "consent").slice(0, 3),
    buyer_type: buyerFields.buyer_type.slice(0, 16), buyer_cnpj: buyerFields.buyer_cnpj.slice(0, 18),
    buyer_legal_name: buyerFields.buyer_legal_name.slice(0, 180), buyer_address: buyerFields.buyer_address.slice(0, 300),
  };
  const cpf = text(form, "cpf").replace(/\D/g, "");
  if (!/^\d{11}$/.test(cpf) || values.consent !== "yes") return { message: "Confira o CPF e confirme a autorização para enviar.", values };
  const company = parseBuyerCompany(buyerFields);
  if (!company.ok) return { message: company.message, values };
  const token = randomBytes(32).toString("base64url");
  const unavailable = "Não foi possível confirmar o envio. Confira as fichas enviadas antes de tentar novamente.";
  let reference: string;
  try {
    const { data, error } = await client.rpc("field_opportunity_submit", {
      p_id: id, p_cpf: cpf, p_consent: true, p_hash: createHash("sha256").update(token).digest("hex"),
      ...(company.value ? { p_buyer_company: company.value } : {}),
    });
    if (data?.error === "already_sent") return { message: "A ficha já foi enviada. Consulte as fichas no painel.", values };
    if (data?.error === "invalid_cpf") return { message: "CPF inválido. Confira os números com o cliente.", values };
    if (data?.error === "invalid_buyer_company") return { message: "A ficha para empresa está disponível em lojas de pneus. Confira a loja da oportunidade.", values };
    if (error || !data?.id || !uuid(data.id)) return { message: unavailable, values };
    reference = data.id;
  } catch {
    return { message: unavailable, values };
  }
  (await cookies()).set(fieldReceiptCookie(user.id, reference, token));
  revalidatePath("/rua");
  revalidatePath("/rua/oportunidades");
  redirect(`/rua/nova?referencia=${reference}`);
}
