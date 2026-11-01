"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const cents = (value: string) => { const number = Number(value.replace(/\./g, "").replace(",", ".")); return Number.isFinite(number) ? Math.round(number * 100) : NaN; };
/** Only relative paths of the user's own panel (never an external URL). */
const back = (formData: FormData, fallback: string) => { const value = field(formData, "back"); return /^\/(loja|operador)(\/[A-Za-z0-9_/?=&%.-]*)?$/.test(value) ? value : fallback; };

async function storeContext(adminOnly = false) {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !context.membership.store_id || !(role === "store_admin" || role === "store_staff")) redirect("/entrar");
  if (adminOnly && role !== "store_admin") redirect("/acesso-negado");
  return context;
}

// ---- 1. CPF lookup ---------------------------------------------------------------------------
export type CpfLookup = {
  cpf: string; known: boolean; customer_id: string | null; name: string | null; active_purchases: number; finished_purchases: number;
  open_cents: number; late_installments: number; max_days_late: number; paid_installments: number; pending_applications: number;
  restricted: boolean; limit_cents: number | null;
};
export type CpfLookupState = { result?: CpfLookup; error?: string };

export async function lookupCpf(_previous: CpfLookupState, formData: FormData): Promise<CpfLookupState> {
  const context = await storeContext();
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  if (cpf.length !== 11) return { error: "Digite os 11 números do CPF." };
  const { data, error } = await context.client.rpc("store_cpf_lookup", { p_cpf: cpf });
  if (error) return { error: "Não foi possível consultar agora. Tente de novo." };
  const result = data as CpfLookup & { error?: string };
  if (result.error === "invalid_cpf") return { error: "CPF inválido. Confira os números." };
  if (result.error === "too_many") return { error: "Muitas consultas em pouco tempo. Aguarde alguns minutos." };
  return { result };
}

// ---- 3. Saved products -------------------------------------------------------------------------
const productSchema = z.object({
  name: z.string().min(2).max(120),
  price_cents: z.number().int().min(1).max(99_999_999_999),
  entry_cents: z.number().int().min(0),
  installment_count: z.number().int().min(1).max(48),
  payment_frequency: z.enum(["monthly", "weekly", "fortnightly"]),
}).refine((value) => value.entry_cents < value.price_cents);

export async function saveProduct(formData: FormData) {
  const context = await storeContext(true);
  const parsed = productSchema.safeParse({
    name: field(formData, "name"), price_cents: cents(field(formData, "price")), entry_cents: cents(field(formData, "entry") || "0"),
    installment_count: Number(field(formData, "installment_count")), payment_frequency: field(formData, "payment_frequency"),
  });
  if (!parsed.success) redirect("/loja/produtos?erro=1");
  const id = field(formData, "id");
  const values = { ...parsed.data, updated_at: new Date().toISOString() };
  const { error } = /^[0-9a-f-]{36}$/i.test(id)
    ? await context.client.from("store_products").update(values).eq("id", id)
    : await context.client.from("store_products").insert({ ...values, store_id: context.membership!.store_id, created_by: context.user.id });
  if (error) redirect("/loja/produtos?erro=1");
  revalidatePath("/loja/produtos");
  redirect("/loja/produtos?salvo=1");
}

export async function toggleProduct(formData: FormData) {
  const context = await storeContext(true);
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect("/loja/produtos?erro=1");
  const { error } = await context.client.from("store_products").update({ active: field(formData, "active") === "true", updated_at: new Date().toISOString() }).eq("id", id.data);
  if (error) redirect("/loja/produtos?erro=1");
  revalidatePath("/loja/produtos");
  redirect("/loja/produtos");
}

// ---- 6. Staff visibility ----------------------------------------------------------------------
export async function setStaffVisibility(formData: FormData) {
  const context = await storeContext(true);
  const { error } = await context.client.rpc("set_staff_visibility", { p_own_only: field(formData, "own_only") === "true" });
  if (error) redirect("/loja/equipe?erro=visibilidade");
  revalidatePath("/loja/equipe");
  redirect("/loja/equipe?visibilidade=1");
}

// ---- 2. Self-service forms received ------------------------------------------------------------
export async function setPreApplicationStatus(formData: FormData) {
  const context = await storeContext();
  const id = z.uuid().safeParse(field(formData, "id"));
  const status = field(formData, "status");
  if (!id.success || !["opened", "converted", "discarded"].includes(status)) redirect("/loja/fichas?erro=1");
  const { error } = await context.client.rpc("set_pre_application_status", { p_id: id.data, p_status: status });
  if (error) redirect("/loja/fichas?erro=1");
  revalidatePath("/loja/fichas");
  if (status === "opened") redirect(`/loja/solicitacoes/nova?ficha=${id.data}`);
  redirect("/loja/fichas");
}

// ---- 11. Cancellation / return request --------------------------------------------------------
export async function requestSaleCancellation(formData: FormData) {
  const context = await storeContext();
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const path = back(formData, "/loja/solicitacoes");
  const kind = field(formData, "kind");
  const reason = field(formData, "reason");
  if (!saleId.success || !["cancelamento", "devolucao"].includes(kind) || reason.length < 5 || reason.length > 280) redirect(`${path}${path.includes("?") ? "&" : "?"}erro=pedido-cancelamento`);
  const { error } = await context.client.rpc("request_sale_cancellation", { p_sale_id: saleId.data, p_kind: kind, p_reason: reason });
  if (error) redirect(`${path}${path.includes("?") ? "&" : "?"}erro=pedido-cancelamento`);
  revalidatePath(path.split("?")[0]);
  redirect(`${path}${path.includes("?") ? "&" : "?"}pedido=1`);
}

export async function decideSaleCancellation(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect("/operador/cancelamentos?erro=1");
  const { error } = await context.client.rpc("decide_sale_cancellation", { p_id: id.data, p_approve: field(formData, "approve") === "true", p_note: field(formData, "note").slice(0, 500) });
  if (error) redirect(`/operador/cancelamentos?erro=${error.code === "42501" ? "permissao" : "1"}`);
  revalidatePath("/operador/cancelamentos");
  redirect("/operador/cancelamentos?decidido=1");
}

// ---- 12. Messages inside the application ------------------------------------------------------
export async function postApplicationMessage(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active) redirect("/entrar");
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  const body = field(formData, "body");
  const fallback = context.membership.role === "operator" ? "/operador/fila" : "/loja/solicitacoes";
  const path = back(formData, fallback);
  if (!applicationId.success || body.length < 1 || body.length > 2000) redirect(`${path}?erro=mensagem`);
  const { error } = await context.client.rpc("post_application_message", { p_application_id: applicationId.data, p_body: body });
  if (error) redirect(`${path}?erro=mensagem`);
  revalidatePath(path);
  redirect(`${path}?mensagem=1#conversa`);
}

// ---- 4. Contract accepted at the counter ------------------------------------------------------
export type CounterAcceptState = { ok?: boolean; message?: string };
const COUNTER_ERRORS: Record<string, string> = {
  not_verified: "Confirme o código do cliente (enviado ao celular ou e-mail dele) antes do aceite no balcão.",
  name_mismatch: "O nome digitado não confere com o cadastro. O cliente deve digitar o nome completo.",
  text_changed: "O contrato foi atualizado. Recarregue a página e leia de novo.",
  already_accepted: "O contrato já foi aceito.", no_contract: "Esta venda não tem contrato pendente.", not_found: "Venda não encontrada.",
};

export async function counterAcceptContract(_previous: CounterAcceptState, formData: FormData): Promise<CounterAcceptState> {
  const context = await storeContext();
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  if (!saleId.success || formData.get("agree") !== "yes") return { message: "O cliente precisa marcar que leu e concorda." };
  const { data, error } = await context.client.rpc("store_counter_accept_contract", { p_sale_id: saleId.data, p_full_name: field(formData, "full_name"), p_sha256: field(formData, "sha256") });
  if (error) return { message: "Não foi possível registrar o aceite agora." };
  if (data !== "accepted") return { message: COUNTER_ERRORS[String(data)] ?? "Não foi possível registrar o aceite." };
  revalidatePath("/loja/solicitacoes/[id]", "page");
  return { ok: true };
}

// ---- Goals (store admin) ----------------------------------------------------------------------
export async function saveGoal(formData: FormData) {
  const context = await storeContext(true);
  const target = cents(field(formData, "target"));
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  const now = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const month = `${now.slice(0, 7)}-01`;
  if (!Number.isSafeInteger(target) || target <= 0) redirect("/loja/desempenho?erro=meta");
  let existing = context.client.from("store_goals").select("id").eq("month", month);
  existing = userId.success ? existing.eq("user_id", userId.data) : existing.is("user_id", null);
  const { data: found } = await existing.maybeSingle();
  const { error } = found
    ? await context.client.from("store_goals").update({ target_cents: target }).eq("id", found.id)
    : await context.client.from("store_goals").insert({ store_id: context.membership!.store_id, month, user_id: userId.success ? userId.data : null, target_cents: target, created_by: context.user.id });
  if (error) redirect("/loja/desempenho?erro=meta");
  revalidatePath("/loja/desempenho");
  revalidatePath("/loja");
  redirect("/loja/desempenho?meta=1");
}
