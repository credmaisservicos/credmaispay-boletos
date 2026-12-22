"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const RELATIONS = ["familiar", "conjuge", "amigo", "trabalho", "vizinho", "outro"] as const;

async function store() {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !context.membership.store_id || !(role === "store_admin" || role === "store_staff")) redirect("/entrar");
  return context;
}
async function operator() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  return context;
}

// ---- Store: reference contacts of a customer -----------------------------------------------------
export async function addCustomerReference(formData: FormData) {
  const context = await store();
  if (!storeCan(context.membership!, "clientes_editar")) redirect("/acesso-negado");
  const customerId = z.uuid().safeParse(field(formData, "customer_id"));
  if (!customerId.success) redirect("/loja/clientes");
  const back = `/loja/clientes/${customerId.data}`;
  const name = field(formData, "name");
  const phone = field(formData, "phone").replace(/\D/g, "");
  const relation = z.enum(RELATIONS).safeParse(field(formData, "relation"));
  if (name.length < 2 || name.length > 120 || !/^\d{10,11}$/.test(phone) || !relation.success) redirect(`${back}?erro=referencia`);
  const { count, error: countError } = await context.client.from("customer_references").select("id", { count: "exact", head: true }).eq("customer_id", customerId.data);
  if (countError) redirect(`${back}?erro=indisponivel`);
  if ((count ?? 0) >= 5) redirect(`${back}?erro=referencia`);
  const { error } = await context.client.from("customer_references").insert({ store_id: context.membership!.store_id, customer_id: customerId.data, name, phone, relation: relation.data, created_by: context.user.id });
  revalidatePath(back);
  redirect(`${back}?${error ? "erro=referencia" : "referencia=1"}`);
}

export async function deleteCustomerReference(formData: FormData) {
  const context = await store();
  if (!storeCan(context.membership!, "clientes_editar")) redirect("/acesso-negado");
  const id = z.uuid().safeParse(field(formData, "id"));
  const customerId = z.uuid().safeParse(field(formData, "customer_id"));
  if (!id.success || !customerId.success) redirect("/loja/clientes");
  await context.client.from("customer_references").delete().eq("id", id.data);
  revalidatePath(`/loja/clientes/${customerId.data}`);
  redirect(`/loja/clientes/${customerId.data}?referencia=1`);
}

// ---- Operator: announcements shown in the customer app ------------------------------------------
export async function createCustomerAnnouncement(formData: FormData) {
  const context = await operator();
  if (!operatorCan(context.membership!.operator_role, "admin")) redirect("/operador/avisos-clientes?erro=permissao");
  const title = field(formData, "title"), body = field(formData, "body");
  const tone = z.enum(["info", "aviso", "promo"]).safeParse(field(formData, "tone"));
  const from = field(formData, "visible_from"), until = field(formData, "visible_until");
  const toIso = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00-03:00`).toISOString() : null;
  const fromIso = toIso(from) ?? new Date().toISOString();
  const untilIso = until ? toIso(until) : null;
  if (title.length < 3 || title.length > 120 || body.length < 3 || body.length > 1500 || !tone.success || (until && !untilIso) || (untilIso && untilIso <= fromIso)) redirect("/operador/avisos-clientes?erro=1");
  const { error } = await context.client.from("customer_announcements").insert({ title, body, tone: tone.data, visible_from: fromIso, visible_until: untilIso, created_by: context.user.id });
  if (error) redirect(`/operador/avisos-clientes?erro=${error.code === "42501" ? "permissao" : "salvar"}`);
  revalidatePath("/operador/avisos-clientes");
  redirect("/operador/avisos-clientes?criado=1");
}

export async function deleteCustomerAnnouncement(formData: FormData) {
  const context = await operator();
  if (!operatorCan(context.membership!.operator_role, "admin")) redirect("/operador/avisos-clientes?erro=permissao");
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect("/operador/avisos-clientes?erro=remover");
  // RLS blocks silently (no error, no row): only a deleted row counts as removed.
  const { data, error } = await context.client.from("customer_announcements").delete().eq("id", id.data).select("id");
  if (error || !data?.length) redirect("/operador/avisos-clientes?erro=remover");
  revalidatePath("/operador/avisos-clientes");
  redirect("/operador/avisos-clientes?removido=1");
}

// ---- Customer: contact preferences --------------------------------------------------------------
export async function removePasskey(formData: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect("/cliente/seguranca");
  const result = await customerRpc<string>("customer_passkey_remove", { p_token: token, p_id: id.data });
  if (result === "invalid_session") redirect("/cliente");
  if (result !== "ok" && result !== "not_found") redirect("/cliente/seguranca?erro=1");
  redirect("/cliente/seguranca?biometria=removida");
}

export async function setContactPreference(formData: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const channel = field(formData, "channel");
  if (channel !== "whatsapp" && channel !== "email") redirect("/cliente/seguranca");
  const result = await customerRpc<string>("customer_set_contact_pref", { p_token: token, p_channel: channel, p_allowed: field(formData, "allowed") === "yes" });
  if (result === "invalid_session") redirect("/cliente");
  if (result !== "ok") redirect("/cliente/seguranca?erro=1");
  redirect("/cliente/seguranca?preferencia=1");
}
