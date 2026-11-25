"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { cashDay } from "@/lib/store/daily-cash";
import { ACTIVE_UNIT_COOKIE, parseUnitId } from "@/lib/store/active-unit.mjs";
import { REGISTRATION_KEYS, validatePayoutPix, validateRegistration, type RegistrationState, type RegistrationValues } from "@/lib/store/registration";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Picks the unit of this browser. The database confirms the account may use it; the cookie is only the default of a fresh page load. */
export async function selectUnit(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role)) redirect("/entrar");
  const id = parseUnitId(formData.get("unit_id"));
  if (!id) redirect("/unidades?erro=acesso");
  const client = await createSupabaseServerClient({ unit: id });
  const { data } = client ? await client.rpc("current_unit") : { data: null };
  const unit = data?.[0];
  if (unit?.store_id !== id) redirect("/unidades?erro=acesso");
  const destination = formData.get("destination");
  const financeDestination = destination === "financeiro" || destination === "caixa" || destination === "recebimentos" || destination === "revisao";
  if (financeDestination && unit.role !== "store_admin") redirect("/unidades?erro=acesso");
  const requestedDay = formData.get("day");
  const day = typeof requestedDay === "string" && cashDay(requestedDay) === requestedDay ? requestedDay : "";
  (await cookies()).set(ACTIVE_UNIT_COOKIE, id, { path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production", httpOnly: false });
  revalidatePath("/loja", "layout");
  if (destination === "financeiro") redirect(day ? `/loja/financeiro?dia=${day}` : "/loja/financeiro");
  if (destination === "caixa") redirect(day ? `/loja/caixa?dia=${day}` : "/loja/caixa");
  if (destination === "recebimentos") redirect(day ? `/loja/repasses?credito=${day}#credito` : "/loja/repasses#resumo");
  if (destination === "revisao") redirect("/loja/repasses?filtro=revisao#extrato");
  redirect("/loja");
}

const DB_MESSAGES: [string, string][] = [
  ["already submitted", "Já existe um pedido com este CNPJ/CPF em análise ou aprovado. Fale com a CredMaisPay."],
  ["too many pending units", "Há pedidos demais aguardando análise. Espere a CredMaisPay responder."],
  ["store admin access required", "Só o responsável pela loja pode adicionar unidades."],
  ["invalid identity", "Confira o CNPJ/CPF e o CPF do responsável."],
];

/** The owner asks for another unit with the login they already have. Nothing is created or billed until the operator approves it. */
export async function submitUnitSignup(_previous: RegistrationState, formData: FormData): Promise<RegistrationState> {
  const values: RegistrationValues = Object.fromEntries([...REGISTRATION_KEYS, "payout_pix_key", "payout_pix_key_type"].map((key) => {
    const item = formData.get(key);
    return [key, typeof item === "string" ? item.trim().slice(0, 200) : ""];
  }));
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "store_admin") return { message: "Só o responsável pela loja pode adicionar unidades.", values };
  if (formData.get("terms") !== "yes") return { message: "Para enviar, aceite os termos de uso e a política de privacidade.", values };
  const { ok, errors, data } = validateRegistration(values, false, true);
  const pix = validatePayoutPix(values);
  if (!ok || (!pix.data && Object.keys(pix.errors).length)) return { message: "Confira os campos destacados.", fieldErrors: { ...errors, ...pix.errors }, values };
  // The e-mail of the responsible person is always this login; the database sets it again.
  const email = z.email().safeParse(context.user.email ?? "");
  const { error } = await context.client.rpc("submit_unit_signup", { p_data: { ...data, responsible_email: email.success ? email.data : "", ...(pix.data ?? {}) } });
  if (error) return { message: DB_MESSAGES.find(([key]) => error.message.includes(key))?.[1] ?? "Não foi possível enviar o pedido. Confira os dados e tente de novo.", values };
  revalidatePath("/unidades");
  redirect("/unidades?solicitada=1");
}
