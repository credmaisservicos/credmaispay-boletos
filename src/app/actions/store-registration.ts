"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorStoreHref, storeDirectoryQuery } from "@/lib/operator/store-directory.mjs";
import { REGISTRATION_KEYS, validateRegistration, type RegistrationState, type RegistrationValues } from "@/lib/store/registration";

const DB_MESSAGES: Record<string, string> = {
  "cnpj already registered": "Já existe uma loja com este CNPJ.",
  "cpf already registered": "Já existe uma loja com este CPF.",
  "invalid cnpj": "CNPJ inválido.",
  "invalid cpf": "CPF inválido.",
  "invalid responsible cpf": "CPF do responsável inválido.",
};

function readValues(formData: FormData): RegistrationValues {
  return Object.fromEntries(REGISTRATION_KEYS.map((key) => { const item = formData.get(key); return [key, typeof item === "string" ? item.slice(0, 200) : ""]; }));
}

async function requireAdmin() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || (context.membership.operator_role ?? "admin") !== "admin") redirect("/acesso-negado");
  return context;
}

/** Admin registers a store with the complete data (the database validates again). */
export async function registerStore(_previous: RegistrationState, formData: FormData): Promise<RegistrationState> {
  const context = await requireAdmin();
  const values = readValues(formData);
  const { ok, errors, data } = validateRegistration(values, true, true);
  if (!ok) return { message: "Confira os campos destacados.", fieldErrors: errors, values };
  const { data: id, error } = await context.client.rpc("register_store", { p_data: data });
  if (error || typeof id !== "string") {
    const known = Object.entries(DB_MESSAGES).find(([key]) => error?.message?.includes(key));
    return { message: known?.[1] ?? (error?.code === "23505" ? "Identificador já usado por outra loja. Escolha outro." : "Não foi possível cadastrar a loja."), values };
  }
  revalidatePath("/operador/lojas");
  redirect(`/operador/lojas/${id}?criada=1`);
}

/** Admin updates the store registration. */
export async function updateStoreRegistration(_previous: RegistrationState, formData: FormData): Promise<RegistrationState> {
  const context = await requireAdmin();
  const storeId = z.uuid().safeParse(formData.get("store_id"));
  if (!storeId.success) redirect("/operador/lojas");
  const values = readValues(formData);
  const { ok, errors, data } = validateRegistration(values, false);
  if (!ok) return { message: "Confira os campos destacados.", fieldErrors: errors, values };
  const { error } = await context.client.rpc("update_store_registration", { p_store_id: storeId.data, p_data: data });
  if (error) {
    const known = Object.entries(DB_MESSAGES).find(([key]) => error.message?.includes(key));
    return { message: known?.[1] ?? "Não foi possível salvar o cadastro.", values };
  }
  revalidatePath(`/operador/lojas/${storeId.data}`);
  redirect(operatorStoreHref(storeId.data, { cadastro: "1", voltar: storeDirectoryQuery(formData.get("voltar")) }));
}
