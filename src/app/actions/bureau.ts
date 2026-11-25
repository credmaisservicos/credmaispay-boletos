"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { issueStoreCreditTopupCharge } from "@/lib/bank/store-credit-charge";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { refreshOwnConsultation, submitConsultation, syncBureauCatalog } from "@/lib/bureau/run";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";
import { parseMoneyCents } from "@/lib/ui/money";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const items = (formData: FormData) => formData.getAll("items").filter((value): value is string => typeof value === "string" && /^[a-z0-9_]{2,60}$/.test(value)).slice(0, 15);
/** Database error messages raised on purpose (start_*_consultation) become the page error codes. */
const KNOWN = ["saldo_insuficiente", "consulta_desligada", "consentimento_obrigatorio", "finalidade_obrigatoria", "finalidade_invalida", "nonce_reutilizada", "request_nonce_obrigatorio", "request_nonce_indisponivel", "documento_invalido", "itens_invalidos", "cep_obrigatorio", "cep_invalido", "orcamento_excedido"];
const errorCode = (message: string | undefined) => KNOWN.find((code) => message?.includes(code)) ?? "falha";

async function storeContext() {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !context.membership.store_id || !(role === "store_admin" || role === "store_staff")) redirect("/entrar");
  return { ...context, membership: context.membership };
}
async function operatorContext(permission: "credit" | "admin") {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership.operator_role ?? "admin", permission)) redirect("/operador/fila?sem-permissao=1");
  return context;
}

/** Store runs a paid consultation: the database validates, checks consent and debits before the provider is called. */
export async function runStoreConsultation(formData: FormData) {
  const context = await storeContext();
  if (!storeCan(context.membership, "vender") || !storeCan(context.membership, "consultas")) redirect("/loja?permissao=1");
  if (!bureauConfigured()) redirect("/loja/consultas?erro=indisponivel");
  const requestNonce = z.uuid().safeParse(field(formData, "request_nonce"));
  if (!requestNonce.success) redirect("/loja/consultas?erro=request_nonce_obrigatorio");
  const { data: id, error } = await context.client.rpc("start_store_consultation", {
    p_request_nonce: requestNonce.data, p_document: field(formData, "document"), p_items: items(formData), p_cep: field(formData, "cep") || null,
    p_consent: formData.get("consent") === "on", p_fresh: formData.get("fresh") === "on",
  });
  if (error || typeof id !== "string") redirect(`/loja/consultas?erro=${errorCode(error?.message)}`);
  const sent = await submitConsultation(id);
  revalidatePath("/loja/consultas");
  if (!sent.ok) redirect(`/loja/consultas/${id}?erro=${sent.code === "submission_uncertain" ? "incerto" : sent.code === "limite_taxa" || sent.code === "limite_concorrencia" ? "limite" : "provedor"}`);
  redirect(`/loja/consultas/${id}`);
}

/** Store admin or finance: Pix to add balance (minimum R$ 50). The webhook credits it once. */
export async function createStoreCreditTopup(formData: FormData) {
  const context = await storeContext();
  if (!storeCan(context.membership, "financeiro") || !storeCan(context.membership, "consultas")) redirect("/loja?permissao=1");
  const amount = parseMoneyCents(field(formData, "amount"));
  if (!Number.isInteger(amount) || amount < 5000 || amount > 1_000_000) redirect("/loja/consultas/recarga?erro=valor");
  const result = await issueStoreCreditTopupCharge(context.client, amount);
  revalidatePath("/loja/consultas/recarga");
  redirect(result === "created" ? "/loja/consultas/recarga?pix=1" : `/loja/consultas/recarga?erro=${result}`);
}

/** Called by the pending-consultation poller. Access is proven by reading the row with the session. */
export async function refreshBureauConsultation(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const context = await getAccessContext();
  if (!context?.membership?.active) return null;
  return refreshOwnConsultation(context.client, id);
}

/** Operator (credit) pulls the application's customer CPF, paid by CredMaisPay. The CPF never comes from the browser. */
export async function pullOperatorConsultation(formData: FormData) {
  const context = await operatorContext("credit");
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  const back = field(formData, "back") === "analise" ? `/operador/analise?id=${applicationId.data ?? ""}` : `/operador/solicitacoes/${applicationId.data ?? ""}`;
  const sep = back.includes("?") ? "&" : "?";
  if (!applicationId.success) redirect("/operador/fila");
  if (!bureauConfigured()) redirect(`${back}${sep}bureau=indisponivel#bureau`);
  const args = { p_application_id: applicationId.data, p_items: items(formData), p_fresh: formData.get("fresh") === "on" };
  const requestNonce = z.uuid().safeParse(field(formData, "request_nonce"));
  if (!requestNonce.success) redirect(`${back}${sep}request_nonce_obrigatorio#bureau`);
  const { data: id, error } = await context.client.rpc("start_operator_consultation", { p_request_nonce: requestNonce.data, ...args });
  if (error || typeof id !== "string") redirect(`${back}${sep}bureau=${errorCode(error?.message)}#bureau`);
  const sent = await submitConsultation(id);
  revalidatePath(back.split("?")[0]);
  redirect(`${back}${sep}bureau=${sent.ok ? "ok" : sent.code === "submission_uncertain" ? "incerto" : sent.code === "limite_taxa" || sent.code === "limite_concorrencia" ? "limite" : "provedor"}#bureau`);
}

/** Owner/credit operator consults any CPF or CNPJ from the panel, with the stated purpose (LGPD), paid by CredMaisPay. */
export async function runOperatorFreeConsultation(formData: FormData) {
  const context = await operatorContext("credit");
  if (!bureauConfigured()) redirect("/operador/consultas?erro=indisponivel");
  const requestNonce = z.uuid().safeParse(field(formData, "request_nonce"));
  if (!requestNonce.success) redirect("/operador/consultas?erro=request_nonce_obrigatorio");
  const { data: id, error } = await context.client.rpc("start_operator_free_consultation", {
    p_request_nonce: requestNonce.data, p_document: field(formData, "document"), p_items: items(formData), p_cep: field(formData, "cep") || null,
    p_purpose: field(formData, "purpose"), p_consent: formData.get("consent") === "on", p_fresh: formData.get("fresh") === "on",
  });
  if (error || typeof id !== "string") redirect(`/operador/consultas?erro=${errorCode(error?.message)}`);
  const sent = await submitConsultation(id);
  revalidatePath("/operador/consultas");
  redirect(`/operador/consultas/${id}${sent.ok ? "" : `?erro=${sent.code === "submission_uncertain" ? "incerto" : sent.code === "limite_taxa" || sent.code === "limite_concorrencia" ? "limite" : "provedor"}`}`);
}

const percentToBps = (value: string) => {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value);
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : Number.NaN;
};

/** Admin: markup per item, default items for the analysis and the store switch. */
export async function saveBureauSettings(formData: FormData) {
  const context = await operatorContext("admin");
  const markup = percentToBps(field(formData, "markup_percent"));
  if (!Number.isInteger(markup) || markup < 0 || markup > 50000) redirect("/operador/configuracoes/consultas?erro=bureau");
  const days = Number(field(formData, "reuse_days"));
  const defaultItems = z.array(z.string().regex(/^[a-z0-9_]{2,60}$/)).max(15).safeParse(formData.getAll("items"));
  if (!Number.isInteger(days) || days < 0 || days > 365 || !defaultItems.success) redirect("/operador/configuracoes/consultas?erro=bureau");
  const { error } = await context.client.rpc("set_bureau_settings_full", {
    p_markup_bps: markup, p_store_enabled: formData.get("store_enabled") === "on", p_default_items: defaultItems.data, p_reuse_days: days,
  });
  if (error) redirect("/operador/configuracoes/consultas?erro=bureau");
  revalidatePath("/operador/configuracoes", "layout");
  redirect("/operador/configuracoes/consultas?bureau=1");
}

/** Admin: fetch the provider catalog now (prices). */
export async function refreshBureauCatalog() {
  const context = await operatorContext("admin");
  const result = await syncBureauCatalog(context.client, true);
  revalidatePath("/operador/consultas");
  redirect(`/operador/consultas?catalogo=${result}`);
}

/** Admin: manual balance adjustment with reason (audited in the database). */
export async function adjustStoreCredit(formData: FormData) {
  const context = await operatorContext("admin");
  const store = z.uuid().safeParse(field(formData, "store_id"));
  const raw = field(formData, "amount");
  const negative = raw.startsWith("-");
  const cents = parseMoneyCents(raw.replace(/^-/, ""));
  const reason = field(formData, "reason");
  if (!store.success || !Number.isInteger(cents) || cents <= 0 || reason.length < 3 || reason.length > 300) redirect("/operador/consultas?erro=ajuste");
  const { error } = await context.client.rpc("adjust_store_credit", { p_store_id: store.data, p_amount_cents: negative ? -cents : cents, p_reason: reason });
  if (error) redirect(`/operador/consultas?erro=${error.message?.includes("saldo_insuficiente") ? "ajuste-saldo" : "ajuste"}`);
  revalidatePath("/operador/consultas");
  redirect("/operador/consultas?ajuste=1");
}

/** Operator admin reconciles an ambiguous bureau submission after checking the provider portal. */
export async function resolveBureauSubmission(formData: FormData) {
  const context = await operatorContext("admin");
  const id = z.uuid().safeParse(field(formData, "consultation_id"));
  const resolution = field(formData, "resolution");
  if (!id.success || !["provider_id", "confirmed_not_submitted"].includes(resolution)) redirect("/operador/consultas");
  const providerId = field(formData, "provider_id");
  if (resolution === "provider_id" && !/^[A-Za-z0-9_-]{1,120}$/.test(providerId)) redirect(`/operador/consultas/${id.data}?erro=reconciliacao`);
  const { error } = await context.client.rpc("resolve_bureau_submission_uncertain", {
    p_id: id.data,
    p_resolution: resolution,
    p_provider_id: resolution === "provider_id" ? providerId : null,
    p_sandbox: formData.get("sandbox") === "on",
    p_confirm: resolution === "confirmed_not_submitted" && formData.get("confirm_not_submitted") === "on",
  });
  if (error) redirect(`/operador/consultas/${id.data}?erro=reconciliacao`);
  revalidatePath(`/operador/consultas/${id.data}`);
  revalidatePath("/operador/saude");
  redirect(`/operador/consultas/${id.data}?reconciliada=1`);
}
