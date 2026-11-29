"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { cashDay } from "@/lib/store/daily-cash";
import { ACTIVE_UNIT_COOKIE, parseUnitId } from "@/lib/store/active-unit.mjs";
import { storeCan } from "@/lib/store/permissions";
import { REGISTRATION_KEYS, validatePayoutPix, validateRegistration, type RegistrationState, type RegistrationValues } from "@/lib/store/registration";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Picks the unit of this browser. The database confirms the account may use it; the cookie is only the default of a fresh page load. */
export async function selectUnit(formData: FormData) {
  redirect((await selectUnitForNavigation(formData)).href);
}

export async function selectUnitForNavigation(formData: FormData): Promise<{ href: string; unitId?: string }> {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role)) return { href: "/entrar" };
  const id = parseUnitId(formData.get("unit_id"));
  const denied = { href: "/unidades?erro=acesso" };
  if (!id) return denied;
  const client = await createSupabaseServerClient({ unit: id });
  const { data } = client ? await client.rpc("current_unit") : { data: null };
  const unit = data?.[0];
  if (unit?.store_id !== id) return denied;
  const destination = formData.get("destination");
  const financeDestination = destination === "financeiro" || destination === "caixa" || destination === "recebimentos" || destination === "revisao" || destination === "mensalidade";
  if (financeDestination && unit.role !== "store_admin") return denied;
  if (destination === "antecipacoes-enviadas" && !storeCan({
    role: unit.role,
    staff_profile: unit.staff_profile,
    staff_permissions: unit.staff_permissions as Record<string, unknown> | null,
  }, "repasses_ler")) return denied;
  const recordId = parseUnitId(formData.get("record_id"));
  const caseId = parseUnitId(formData.get("case_id"));
  const requestedDay = formData.get("day");
  const day = typeof requestedDay === "string" && cashDay(requestedDay) === requestedDay ? requestedDay : "";
  (await cookies()).set(ACTIVE_UNIT_COOKIE, id, { path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production", httpOnly: false });
  revalidatePath("/loja", "layout");
  let href = "/loja";
  if (destination === "financeiro") href = day ? `/loja/financeiro?dia=${day}` : "/loja/financeiro";
  if (destination === "caixa") href = day ? `/loja/caixa?dia=${day}` : "/loja/caixa";
  if (destination === "recebimentos") href = day ? `/loja/repasses?credito=${day}#credito` : "/loja/repasses#resumo";
  if (destination === "revisao") href = "/loja/repasses?filtro=revisao#extrato";
  if (destination === "antecipacoes-enviadas") href = "/loja/repasses?filtro=concluidos#extrato";
  if (destination === "mensalidade") href = recordId ? `/loja/mensalidade#mensalidade-${recordId}` : "/loja/mensalidade";
  if (destination === "solicitacao" && recordId) href = `/loja/solicitacoes/${recordId}`;
  if (destination === "ficha" && recordId) href = `/loja/fichas?ficha=${recordId}`;
  if (destination === "suporte" && recordId) href = `/loja/suporte/${recordId}`;
  if (destination === "balcao" && recordId) href = `/loja/vendas-pagas/${recordId}`;
  if (destination === "pos-venda" && recordId) href = `/loja/pos-venda?venda=${recordId}#historico`;
  if (destination === "pos-venda-balcao" && recordId) href = `/loja/vendas-pagas/${recordId}${caseId ? `?caso=${caseId}#caso-${caseId}` : "#pos-venda"}`;
  return { href, unitId: id };
}

const DB_MESSAGES: [string, string][] = [
  ["already submitted", "Já existe um pedido com este CNPJ/CPF em análise ou aprovado. Fale com a CredMaisPay."],
  ["too many pending units", "Há pedidos demais aguardando análise. Espere a CredMaisPay responder."],
  ["store admin access required", "Só o responsável pela loja pode adicionar unidades."],
  ["matrix branch administrator required", "Entre na Matriz com a conta autorizada a administrar a rede para solicitar uma filial."],
  ["matrix branch payout unavailable", "Confira o Pix de recebimento da Matriz antes de solicitar uma filial."],
  ["invalid identity", "Confira o CNPJ/CPF e o CPF do responsável."],
];

/** The owner asks for another unit with the login they already have. Nothing is created or billed until the operator approves it. */
export async function submitUnitSignup(_previous: RegistrationState, formData: FormData): Promise<RegistrationState> {
  const matrixBranch = formData.get("matrix_branch") === "yes";
  const keys = matrixBranch ? REGISTRATION_KEYS : [...REGISTRATION_KEYS, "payout_pix_key", "payout_pix_key_type"];
  const values: RegistrationValues = Object.fromEntries(keys.map((key) => {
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
  const { error } = await context.client.rpc(matrixBranch ? "submit_matrix_branch_signup" : "submit_unit_signup", {
    p_data: { ...data, responsible_email: email.success ? email.data : "", ...(pix.data ?? {}) },
  });
  if (error) return { message: DB_MESSAGES.find(([key]) => error.message.includes(key))?.[1] ?? "Não foi possível enviar o pedido. Confira os dados e tente de novo.", values };
  revalidatePath("/unidades");
  redirect(matrixBranch ? "/unidades?solicitada=filial" : "/unidades?solicitada=1");
}
