"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";
import { usableCustomerEmail } from "@/lib/customer/email";
import { ANONYMIZED_CUSTOMER_NAME } from "@/lib/customer/registration-name";
import { customerBirthDate } from "@/lib/validation/customer-birth-date";
import { validCpf } from "@/lib/validation/cpf";
import { parseMoneyCents } from "@/lib/ui/money";
import { cpfHref } from "@/lib/security/document-ref.mjs";

const field = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
async function access() {
  const context = await getAccessContext();
  const membership = context?.membership;
  if (!membership?.active || !(storeCan(membership, "clientes_editar") || (membership.role === "operator" && operatorCan(membership.operator_role, "credit")))) redirect("/acesso-negado");
  return { ...context!, membership };
}
const emailSchema = z.email().max(254);
const schema = z.object({
  full_name: z.string().trim().min(2).max(180).refine((name) => name !== ANONYMIZED_CUSTOMER_NAME, "Informe o nome do cliente."),
  cpf: z.string().refine(validCpf, "Informe um CPF válido."),
  phone: z.string().regex(/^\d{10,11}$/, "Informe telefone com DDD."), email: z.string().nullable(),
  birth_date: customerBirthDate.nullable(),
  postal_code: z.string().regex(/^\d{8}$/).nullable(), address_line: z.string().max(180).nullable(), address_number: z.string().max(30).nullable(),
  address_complement: z.string().max(100).nullable(), neighborhood: z.string().max(100).nullable(), city: z.string().max(100).nullable(),
  state: z.string().regex(/^[A-Z]{2}$/).nullable(), occupation: z.string().max(120).nullable(), monthly_income_cents: z.number().int().min(0).max(99_999_999_999).nullable(),
});
/** `values` hands the typed fields back on an error: React resets the uncontrolled form once the action resolves. */
export type CustomerRegistrationState = { error?: string; values?: Record<string, string> };
export async function saveCustomerRegistration(_previous: CustomerRegistrationState, data: FormData): Promise<CustomerRegistrationState> {
  const { client, membership } = await access();
  const values = Object.fromEntries([...data].filter(([key, value]) => !key.startsWith("$") && key !== "id" && key !== "store_id" && typeof value === "string")) as Record<string, string>;
  const id = field(data, "id"), operator = membership.role === "operator";
  const storeId = operator ? field(data, "store_id") : membership.store_id!;
  if ((id && !z.uuid().safeParse(id).success) || !z.uuid().safeParse(storeId).success || (operator && !id)) return { error: "Cadastro inválido. Abra a ficha novamente.", values };
  const optional = (key: string) => field(data, key) || null;
  const email = optional("email");
  if (!id && email === null) return { error: "Informe o e-mail do novo cadastro.", values };
  if (!id && (!usableCustomerEmail(email) || !emailSchema.safeParse(email).success)) return { error: "Informe um e-mail válido para o novo cadastro.", values };
  const parsed = schema.safeParse({
    full_name: field(data, "full_name"), cpf: field(data, "cpf").replace(/\D/g, ""), phone: field(data, "phone").replace(/\D/g, ""), email,
    birth_date: optional("birth_date"), postal_code: field(data,"postal_code").replace(/\D/g, "") || null,
    address_line: optional("address_line"), address_number: optional("address_number"), address_complement: optional("address_complement"), neighborhood: optional("neighborhood"),
    city: optional("city"), state: optional("state")?.toUpperCase() ?? null, occupation: optional("occupation"), monthly_income_cents: optional("monthly_income") ? parseMoneyCents(field(data,"monthly_income")) : null,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira os dados cadastrais.", values };
  if (id && email && !emailSchema.safeParse(email).success) {
    const { data: stored } = await client.from("customers").select("email").eq("id", id).eq("store_id", storeId).maybeSingle();
    if (stored?.email?.trim() !== email) return { error: "Informe um e-mail válido para atualizar o cadastro.", values };
  }
  const { data: savedId, error } = await client.rpc("save_customer_registration", { p_id: id || null, p_store_id: storeId, p_data: parsed.data });
  if (error?.code === "P04A1") return { error: "Este cadastro está anonimizado.", values };
  if (error?.code === "P04A2") return { error: "Informe um e-mail válido para atualizar o cadastro.", values };
  if (error || !savedId) return { error: error?.code === "23505" ? "Este CPF já está cadastrado nesta loja." : error?.code === "55000" ? "O cadastro está em análise ou a troca do contato de acesso exige verificação. Preserve telefone e e-mail atuais e tente após a análise." : "Não foi possível salvar o cadastro. Confira os dados e tente novamente.", values };
  revalidatePath("/loja/clientes"); revalidatePath("/operador/clientes");
  revalidatePath(`/loja/clientes/${savedId}`); revalidatePath("/operador/cpf/r/[ref]", "page");
  redirect(operator ? `${cpfHref(parsed.data.cpf)}?cadastro=1` : `/loja/clientes/${savedId}?cadastro=1`);
}
export async function manageCustomerRegistration(data: FormData) {
  const { client, membership } = await access();
  const id = field(data,"id"), action = field(data,"operation");
  if (!z.uuid().safeParse(id).success || !["archive","restore","delete"].includes(action)) redirect("/acesso-negado");
  const operator = membership.role === "operator";
  const { data: customer } = await client.from("customers").select("cpf").eq("id",id).maybeSingle();
  const back = operator && customer ? cpfHref(customer.cpf) : `/loja/clientes/${id}`;
  const { error } = await client.rpc("manage_customer_registration", { p_id:id, p_action:action });
  if (error) redirect(`${back}?erro=gestao`);
  revalidatePath("/loja/clientes"); revalidatePath("/operador/clientes"); revalidatePath(back);
  redirect(action === "delete" ? `${operator ? "/operador/clientes" : "/loja/clientes"}?cadastro=1` : `${back}?cadastro=1`);
}
export async function updateCustomerReference(data: FormData) {
  const { client, membership } = await access();
  const id=field(data,"id"), customer=field(data,"customer_id"), name=field(data,"name"), phone=field(data,"phone").replace(/\D/g,""), relation=field(data,"relation");
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(customer).success) redirect("/loja/clientes");
  const { data: row } = await client.from("customers").select("cpf").eq("id",customer).maybeSingle();
  const back=membership.role === "operator" && row ? cpfHref(row.cpf) : `/loja/clientes/${customer}`;
  if (name.length<2 || name.length>120 || !/^\d{10,11}$/.test(phone) || !["familiar","conjuge","amigo","trabalho","vizinho","outro"].includes(relation)) redirect(`${back}?erro=referencia`);
  const { error }=await client.rpc("update_customer_reference",{p_id:id,p_customer_id:customer,p_name:name,p_phone:phone,p_relation:relation});
  revalidatePath(back); redirect(`${back}?${error ? "erro=referencia" : "referencia=1"}`);
}
