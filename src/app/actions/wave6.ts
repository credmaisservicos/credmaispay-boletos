"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";

/** Registers the counter signature already uploaded to the store's private folder (the database checks sale, store and file). */
export async function registerCounterSignature(saleId: string, path: string, signerName: string): Promise<{ ok: boolean }> {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  const storeId = context?.membership?.store_id;
  if (!context?.membership?.active || !storeId || !(role === "store_admin" || role === "store_staff")) return { ok: false };
  const sale = z.uuid().safeParse(saleId);
  const name = signerName.trim();
  if (!sale.success || path !== `${storeId}/${sale.data}.png` || name.length < 3 || name.length > 120) return { ok: false };
  const { error } = await context.client.from("sale_signatures").insert({ sale_id: sale.data, store_id: storeId, object_path: path, signer_name: name, created_by: context.user.id });
  if (error) return { ok: false };
  const { data: row } = await context.client.from("sales").select("application_id").eq("id", sale.data).maybeSingle();
  if (row) revalidatePath(`/loja/solicitacoes/${row.application_id}`);
  return { ok: true };
}

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };

// ---- Branches: the operator links a store user to another store; the user switches between them ----
async function operatorContext() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  return context;
}

export async function grantBranchAccess(formData: FormData) {
  const context = await operatorContext();
  const storeId = z.uuid().safeParse(field(formData, "store_id"));
  if (!storeId.success) redirect("/operador/lojas");
  const back = `/operador/lojas/${storeId.data}`;
  const email = z.email().safeParse(field(formData, "email"));
  const role = field(formData, "role") === "store_admin" ? "store_admin" : "store_staff";
  if (!email.success) redirect(`${back}?filial=email#filiais`);
  const { data, error } = await context.client.rpc("grant_branch_access", { p_email: email.data, p_store_id: storeId.data, p_role: role });
  revalidatePath(back);
  redirect(`${back}?filial=${error ? "erro" : data === "ok" ? "ok" : String(data)}#filiais`);
}

export async function revokeBranchAccess(formData: FormData) {
  const context = await operatorContext();
  const storeId = z.uuid().safeParse(field(formData, "store_id"));
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!storeId.success || !userId.success) redirect("/operador/lojas");
  const { data } = await context.client.rpc("revoke_branch_access", { p_user_id: userId.data, p_store_id: storeId.data });
  revalidatePath(`/operador/lojas/${storeId.data}`);
  redirect(`/operador/lojas/${storeId.data}?filial=${data === "ok" ? "removida" : "ativa"}#filiais`);
}

export async function switchStore(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role)) redirect("/entrar");
  const storeId = z.uuid().safeParse(field(formData, "store_id"));
  if (!storeId.success) redirect("/loja/conta");
  const { data } = await context.client.rpc("switch_store", { p_store_id: storeId.data });
  if (data !== "ok") redirect("/loja/conta?filial=erro");
  revalidatePath("/loja", "layout");
  redirect("/loja");
}
