"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { findOrInviteUser } from "@/lib/auth/invite";
import { operatorCan } from "@/lib/operator/permissions";
import { REGISTRATION_KEYS, validateRegistration, type RegistrationState, type RegistrationValues } from "@/lib/store/registration";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const TOKEN = /^[A-Za-z0-9_-]{32}$/;
const SLUG = /^[a-z0-9-]{2,120}$/;

async function requireAdmin() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role ?? "admin", "admin")) redirect("/acesso-negado");
  return context;
}

/** Public link of the store signup page (store panel host). */
function signupUrl(token: string) {
  const host = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL?.replace(/\/+$/, "") || "https://crediario.sejacredmais.com";
  return `${host}/cadastro-loja/${token}`;
}

export type InviteState = { link?: string; label?: string; error?: string };

/** Admin creates a single-use signup link; the token is shown once and only its hash is stored. */
export async function createStoreSignupInvite(_previous: InviteState, formData: FormData): Promise<InviteState> {
  const context = await requireAdmin();
  const label = String(formData.get("label") ?? "").trim().slice(0, 120);
  const days = z.coerce.number().int().min(1).max(30).safeParse(formData.get("days"));
  if (!days.success) return { error: "Escolha a validade do link (1 a 30 dias)." };
  const token = randomBytes(24).toString("base64url");
  const hash = createHash("sha256").update(token, "utf8").digest("hex");
  const { error } = await context.client.rpc("create_store_signup_invite", { p_token_hash: hash, p_label: label, p_days: days.data });
  if (error) return { error: "Não foi possível gerar o link." };
  revalidatePath("/operador/lojas/cadastros");
  return { link: signupUrl(token), label };
}

export async function revokeStoreSignupInvite(formData: FormData) {
  const context = await requireAdmin();
  const id = z.uuid().safeParse(formData.get("invite_id"));
  if (!id.success) redirect("/operador/lojas/cadastros?erro=link");
  const { error } = await context.client.rpc("revoke_store_signup_invite", { p_invite_id: id.data });
  if (error) redirect("/operador/lojas/cadastros?erro=link");
  revalidatePath("/operador/lojas/cadastros");
  redirect("/operador/lojas/cadastros?link=cancelado");
}

/** Public: the store sends its registration through the link (the database checks the link and marks it used). */
export async function submitStoreSignup(_previous: RegistrationState, formData: FormData): Promise<RegistrationState> {
  const token = String(formData.get("token") ?? "");
  const values: RegistrationValues = Object.fromEntries(REGISTRATION_KEYS.map((key) => { const item = formData.get(key); return [key, typeof item === "string" ? item.slice(0, 200) : ""]; }));
  if (!TOKEN.test(token)) return { message: "Link inválido. Peça um novo link à CredMaisPay.", values };
  if (formData.get("terms") !== "yes") return { message: "Para enviar, aceite os termos de uso e a política de privacidade.", values };
  const { ok, errors, data } = validateRegistration(values, false);
  const email = z.email().safeParse((values.responsible_email ?? "").trim().toLowerCase());
  if (!email.success) (errors as Record<string, string>).responsible_email = "Informe o e-mail do responsável: ele recebe o acesso ao painel.";
  if (!ok || !email.success) return { message: "Confira os campos destacados.", fieldErrors: errors, values };
  const client = await createSupabaseServerClient();
  if (!client) return { message: "Cadastro indisponível no momento. Tente mais tarde.", values };
  const { error } = await client.rpc("submit_store_signup", { p_token: token, p_data: { ...data, responsible_email: email.data } });
  if (error) {
    return { message: error.message?.includes("invite not available")
      ? "Este link já foi usado ou expirou. Peça um novo link à CredMaisPay."
      : "Não foi possível enviar o cadastro. Confira os dados e tente de novo.", values };
  }
  redirect(`/cadastro-loja/${token}?enviado=1`);
}

/** Public: "Cadastre sua loja" on the site. Same review queue, no invite; the database limits signups per IP. */
export async function submitStoreSignupPublic(_previous: RegistrationState, formData: FormData): Promise<RegistrationState> {
  const values: RegistrationValues = Object.fromEntries(REGISTRATION_KEYS.map((key) => { const item = formData.get(key); return [key, typeof item === "string" ? item.slice(0, 200) : ""]; }));
  // Honeypot: a hidden field people never see; bots that fill it get the normal success page and nothing is saved.
  if (String(formData.get("company_site") ?? "").trim()) redirect("/cadastro-loja?enviado=1");
  if (formData.get("terms") !== "yes") return { message: "Para enviar, aceite os termos de uso e a política de privacidade.", values };
  const { ok, errors, data } = validateRegistration(values, false);
  const email = z.email().safeParse((values.responsible_email ?? "").trim().toLowerCase());
  if (!email.success) errors.responsible_email = "Informe o e-mail do responsável: ele recebe o acesso ao painel.";
  if (!ok || !email.success) return { message: "Confira os campos destacados.", fieldErrors: errors, values };
  const forwarded = (await headers());
  const ip = forwarded.get("cf-connecting-ip") ?? forwarded.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  // Only a salted hash of the IP is stored, for the per-IP limit.
  const ipHash = createHash("sha256").update(`store-signup:${ip}:${process.env.CRON_SECRET ?? ""}`, "utf8").digest("hex");
  const client = await createSupabaseServerClient();
  if (!client) return { message: "Cadastro indisponível no momento. Tente mais tarde.", values };
  const { error } = await client.rpc("submit_store_signup_public", { p_data: { ...data, responsible_email: email.data }, p_ip_hash: ipHash });
  if (error) {
    const message = error.message?.includes("already submitted") ? "Já existe um cadastro com este CNPJ/CPF em análise ou aprovado. Fale com a CredMaisPay."
      : error.message?.includes("too many signups") ? "Muitos cadastros em pouco tempo. Tente de novo mais tarde."
      : "Não foi possível enviar o cadastro. Confira os dados e tente de novo.";
    return { message, values };
  }
  redirect("/cadastro-loja?enviado=1");
}

const DB_MESSAGES: Record<string, string> = {
  "cnpj already registered": "já existe uma loja com este CNPJ",
  "cpf already registered": "já existe uma loja com este CPF",
  "invalid cnpj": "CNPJ inválido",
  "invalid cpf": "CPF inválido",
  "invalid responsible cpf": "CPF do responsável inválido",
};

/** Admin approves: the store is created and the responsible person is invited as the store admin. */
export async function approveStoreSignup(formData: FormData) {
  const context = await requireAdmin();
  const id = z.uuid().safeParse(formData.get("request_id"));
  const slug = String(formData.get("slug") ?? "").trim().toLowerCase();
  if (!id.success) redirect("/operador/lojas/cadastros?erro=aprovar");
  if (!SLUG.test(slug)) redirect("/operador/lojas/cadastros?erro=identificador");
  const { data: request } = await context.client.from("store_signup_requests").select("data").eq("id", id.data).maybeSingle();
  const { data: storeId, error } = await context.client.rpc("approve_store_signup", { p_request_id: id.data, p_slug: slug });
  if (error || typeof storeId !== "string") {
    const known = Object.entries(DB_MESSAGES).find(([key]) => error?.message?.includes(key));
    const reason = known ? known[1] : error?.code === "23505" ? "identificador já usado por outra loja" : "não foi possível aprovar";
    redirect(`/operador/lojas/cadastros?erro=aprovar&motivo=${encodeURIComponent(reason)}`);
  }
  revalidatePath("/operador/lojas");
  revalidatePath("/operador/lojas/cadastros");

  // Store created; now the access for its responsible person (the admin key only invites, after the role check above).
  const email = z.email().safeParse(String((request?.data as { responsible_email?: string } | null)?.responsible_email ?? "").trim().toLowerCase());
  const admin = createSupabaseAdminClient();
  if (!email.success || !admin) redirect(`/operador/lojas/${storeId}?criada=1&erro=convite`);
  const invited = await findOrInviteUser(admin, email.data, "store");
  if (!invited.ok) redirect(`/operador/lojas/${storeId}?criada=1&erro=${invited.reason === "email" ? "email" : "convite"}`);
  if (invited.existing) {
    const { data: membership } = await context.client.from("user_memberships").select("store_id, role").eq("user_id", invited.userId).maybeSingle();
    if (membership && (membership.role === "operator" || membership.store_id !== storeId)) redirect(`/operador/lojas/${storeId}?criada=1&erro=outra-loja`);
  }
  const { error: memberError } = await context.client.rpc("assign_store_membership", { p_user_id: invited.userId, p_store_id: storeId, p_role: "store_admin" });
  if (memberError) redirect(`/operador/lojas/${storeId}?criada=1&erro=convite`);
  redirect(`/operador/lojas/${storeId}?criada=1&convite=1`);
}

export async function rejectStoreSignup(formData: FormData) {
  const context = await requireAdmin();
  const id = z.uuid().safeParse(formData.get("request_id"));
  const reason = String(formData.get("reason") ?? "").trim();
  if (!id.success || reason.length < 3 || reason.length > 500) redirect("/operador/lojas/cadastros?erro=recusar");
  const { error } = await context.client.rpc("reject_store_signup", { p_request_id: id.data, p_reason: reason });
  if (error) redirect("/operador/lojas/cadastros?erro=recusar");
  revalidatePath("/operador/lojas/cadastros");
  redirect("/operador/lojas/cadastros?recusado=1");
}
