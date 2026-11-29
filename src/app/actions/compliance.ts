"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { operatorCan, type OperatorPermission } from "@/lib/operator/permissions";
import { cpfHref } from "@/lib/security/document-ref.mjs";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};

/** Operator with a permission; the database re-checks the same rule in every function and policy. */
async function requireOperatorAction(permission: OperatorPermission) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership.operator_role, permission)) redirect("/acesso-negado");
  return context;
}

/** Only operator-panel paths are accepted as a return target. */
const backTo = (formData: FormData, fallback: string) => {
  const value = field(formData, "return_to");
  return /^\/operador(\/[A-Za-z0-9_/?=&%.#-]*)?$/.test(value) ? value.split("#")[0] : fallback;
};
const withParam = (path: string, param: string) => `${path}${path.includes("?") ? "&" : "?"}${param}`;

const percentToBps = (value: string) => {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value);
  if (!match) return Number.NaN;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bps <= 10000 ? bps : Number.NaN;
};
const moneyToCents = (value: string) => {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(value.replace(/\.(?=\d{3}(\D|$))/g, ""));
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : Number.NaN;
};

/** Admin sets the agreement discount cap (share of late charges) for non-admin operators. */
export async function saveAgreementMaxDiscount(formData: FormData) {
  const context = await requireOperatorAction("admin");
  const bps = percentToBps(field(formData, "max_discount_percent"));
  if (!Number.isInteger(bps)) redirect("/operador/configuracoes/descontos?erro=desconto");
  await requireFreshMfa(context.client, "/operador/configuracoes/descontos");
  const { data, error } = await context.client.rpc("set_agreement_max_discount", { p_bps: bps });
  if (error) redirect("/operador/configuracoes/descontos?erro=desconto");
  if (data === "awaiting_second") redirect("/operador/financeiro/aprovacoes?resultado=solicitada");
  revalidatePath("/operador/configuracoes", "layout");
  redirect("/operador/configuracoes/descontos?desconto=1");
}

/** Admin sets store-specific commission, monthly and setup fees (empty = platform default; 0 = exempt). */
export async function saveStoreFees(formData: FormData) {
  const context = await requireOperatorAction("admin");
  const storeId = z.uuid().safeParse(field(formData, "store_id"));
  if (!storeId.success) redirect("/operador/lojas");
  const back = `/operador/lojas/${storeId.data}`;
  const commissionText = field(formData, "commission_percent");
  const feeText = field(formData, "monthly_fee");
  const setupText = field(formData, "setup_fee");
  const commission = commissionText ? percentToBps(commissionText) : null;
  const fee = feeText ? moneyToCents(feeText) : null;
  const setup = setupText ? moneyToCents(setupText) : null;
  if ((commission !== null && !Number.isInteger(commission)) || (fee !== null && !Number.isSafeInteger(fee)) || (setup !== null && !Number.isSafeInteger(setup))) redirect(`${back}?erro=condicoes#condicoes`);
  await requireFreshMfa(context.client, `${back}#condicoes`);
  const { data, error } = await context.client.rpc("set_store_fees_with_setup", { p_store_id: storeId.data, p_commission_rate_bps: commission, p_monthly_fee_cents: fee, p_setup_fee_cents: setup });
  if (error) redirect(`${back}?erro=condicoes#condicoes`);
  if (data === "awaiting_second") redirect("/operador/financeiro/aprovacoes?resultado=solicitada");
  revalidatePath(back);
  redirect(`${back}?condicoes=1#condicoes`);
}

/** An administrator lets the store add the commission to the customer's price (or stops it). */
export async function setStoreCommissionInPrice(formData: FormData) {
  const context = await requireOperatorAction("admin");
  const storeId = z.uuid().safeParse(field(formData, "store_id"));
  if (!storeId.success) redirect("/operador/lojas");
  const back = `/operador/lojas/${storeId.data}`;
  await requireFreshMfa(context.client, `${back}#condicoes`);
  const { error } = await context.client.rpc("set_store_commission_in_price", { p_store_id: storeId.data, p_enabled: field(formData, "enabled") === "true" });
  if (error) redirect(`${back}?erro=comissao-preco#condicoes`);
  revalidatePath(back);
  redirect(`${back}?comissao_preco=1#condicoes`);
}

/** Finance marks an installment 90+ days overdue as a loss (accounting only; it stays collectable). */
export async function writeOffInstallment(formData: FormData) {
  const context = await requireOperatorAction("finance");
  const review = field(formData, "approval_id");
  const requestId = z.uuid().safeParse(review);
  const reviewPath = "/operador/financeiro/aprovacoes";
  const back = review ? reviewPath : backTo(formData, "/operador/vencidas");
  const id = z.uuid().safeParse(field(formData, "installment_id"));
  const reason = z.string().min(3).max(300).safeParse(field(formData, "reason"));
  if (!id.success || !reason.success || (review && !requestId.success)) redirect(withParam(back, "erro=perda"));
  await requireFreshMfa(context.client, back);
  const { data, error } = await context.client.rpc("write_off_installment", {
    p_installment_id: id.data, p_reason: reason.data, ...(requestId.success ? { p_request_id: requestId.data } : {}),
  });
  if (error) redirect(withParam(back, "erro=perda"));
  if (data === "awaiting_second") redirect(`${reviewPath}?resultado=solicitada`);
  if (data === "changed" || data === "own_request") redirect(`${reviewPath}?erro=${data}`);
  revalidatePath(back.split("?")[0]);
  revalidatePath("/operador/vencidas");
  if (review) redirect(`${reviewPath}?resultado=aplicada`);
  redirect(withParam(back, "perda=1"));
}

const ANONYMIZE_RESULTS = new Set(["ok", "open_debt", "in_progress", "retention", "not_found", "invalid"]);

/** Admin anonymizes a customer's personal data (the database checks debt, requests in progress and retention). */
export async function anonymizeCustomer(formData: FormData) {
  const context = await requireOperatorAction("admin");
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  const requestId = z.uuid().safeParse(field(formData, "request_id"));
  if (cpf.length !== 11) redirect("/operador/lgpd?anonimizacao=invalid");
  const { data, error } = await context.client.rpc("anonymize_customer", { p_cpf: cpf, p_request_id: requestId.success ? requestId.data : null });
  const result = !error && typeof data === "string" && ANONYMIZE_RESULTS.has(data) ? data : "erro";
  revalidatePath("/operador/lgpd");
  redirect(`/operador/lgpd?anonimizacao=${result}`);
}

/** Admin ends every session of an operator or store user. */
export async function endUserSessions(formData: FormData) {
  const context = await requireOperatorAction("admin");
  const back = backTo(formData, "/operador/equipe");
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!userId.success) redirect(withParam(back, "erro=sessoes"));
  const { error } = await context.client.rpc("end_user_sessions", { p_user_id: userId.data });
  if (error) redirect(withParam(back, "erro=sessoes"));
  redirect(withParam(back, "sessoes=1"));
}

/** Analyst or admin marks two CPFs as the same person (stored as cpf_a < cpf_b). */
export async function linkCpf(formData: FormData) {
  const context = await requireOperatorAction("credit");
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  const other = field(formData, "other_cpf").replace(/\D/g, "");
  const reason = field(formData, "reason");
  if (cpf.length !== 11) redirect("/operador/clientes");
  const back = cpfHref(cpf);
  if (other.length !== 11 || other === cpf || reason.length < 3 || reason.length > 300) redirect(`${back}?erro=vinculo#mesma-pessoa`);
  const [cpfA, cpfB] = cpf < other ? [cpf, other] : [other, cpf];
  const { error } = await context.client.from("cpf_identity_links").insert({ cpf_a: cpfA, cpf_b: cpfB, reason, created_by: context.user.id });
  if (error) redirect(`${back}?erro=${error.code === "23505" ? "vinculo-duplicado" : "vinculo"}#mesma-pessoa`);
  revalidatePath(back);
  revalidatePath("/operador/cpf/r/[ref]", "page");
  redirect(`${back}?vinculo=1#mesma-pessoa`);
}

/** Admin removes a CPF identity link. */
export async function unlinkCpf(formData: FormData) {
  const context = await requireOperatorAction("admin");
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  const id = z.uuid().safeParse(field(formData, "id"));
  if (cpf.length !== 11) redirect("/operador/clientes");
  const back = cpfHref(cpf);
  if (!id.success) redirect(`${back}?erro=vinculo#mesma-pessoa`);
  const { data, error } = await context.client.from("cpf_identity_links").delete().eq("id", id.data).select("id");
  if (error || !data?.length) redirect(`${back}?erro=vinculo-remover#mesma-pessoa`);
  revalidatePath(back);
  redirect(`${back}?vinculo=removido#mesma-pessoa`);
}
