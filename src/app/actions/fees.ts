"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { isValidCnpj, normalizeCnpj } from "@/lib/validation/cnpj";
import { issueStoreFeeCharge } from "@/lib/bank/store-fee-charge";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";
import { parseMoneyCents } from "@/lib/ui/money";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};

async function requireOperatorAction(permission: "finance" | "admin" = "finance") {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, permission)) redirect("/acesso-negado");
  return context;
}

/** Store (own fee) or operator generates the Pix for a monthly fee. */
export async function createStoreFeeCharge(formData: FormData) {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !role) redirect("/acesso-negado");
  if (role === "operator") {
    if (!operatorCan(context.membership!.operator_role, "finance")) redirect("/acesso-negado");
  } else if (!context.membership?.store_id || !["store_admin", "store_staff"].includes(role)
    || !storeCan(context.membership, "mensalidade_pagar")) redirect("/acesso-negado");
  const back = role === "operator" ? "/operador/mensalidades" : "/loja/mensalidade";
  const id = z.uuid().safeParse(field(formData, "fee_id"));
  if (!id.success) redirect(`${back}?erro=pix-failed`);
  const result = await issueStoreFeeCharge(context.client, id.data);
  revalidatePath(back);
  redirect(result === "created" || result === "active" ? `${back}?pix=1` : `${back}?erro=pix-${result}`);
}

export async function registerStoreFeeBoleto(formData: FormData) {
  const context = await requireOperatorAction();
  const id = z.uuid().safeParse(field(formData, "fee_id"));
  const url = z.url().refine((input) => input.startsWith("https://")).safeParse(field(formData, "boleto_url"));
  const line = field(formData, "digitable_line");
  if (!id.success || !url.success || line.length > 120) redirect("/operador/mensalidades?erro=boleto");
  const { error } = await context.client.rpc("register_store_fee_boleto", { p_fee_id: id.data, p_boleto_url: url.data, p_digitable_line: line || null });
  if (error) redirect("/operador/mensalidades?erro=boleto");
  revalidatePath("/operador/mensalidades");
  redirect("/operador/mensalidades?boleto=1");
}

export async function markStoreFeePaid(formData: FormData) {
  const context = await requireOperatorAction();
  const review = field(formData, "approval_id");
  const requestId = z.uuid().safeParse(review);
  const reviewPath = "/operador/financeiro/aprovacoes";
  const path = review ? reviewPath : "/operador/mensalidades";
  const id = z.uuid().safeParse(field(formData, "fee_id"));
  const paidOn = z.iso.date().safeParse(field(formData, "paid_on"));
  const note = field(formData, "note");
  if (!id.success || !paidOn.success || note.length > 300 || (review && !requestId.success)) redirect(`${path}?erro=baixa`);
  await requireFreshMfa(context.client, path);
  const { data, error } = await context.client.rpc("mark_store_fee_paid", {
    p_fee_id: id.data, p_paid_on: paidOn.data, p_note: note || null, ...(requestId.success ? { p_request_id: requestId.data } : {}),
  });
  if (error) redirect(`${path}?erro=baixa`);
  if (data === "awaiting_second") redirect(`${reviewPath}?resultado=solicitada`);
  if (data === "changed" || data === "own_request") redirect(`${reviewPath}?erro=${data}`);
  revalidatePath("/operador/mensalidades");
  if (review) redirect(`${reviewPath}?resultado=aplicada`);
  redirect("/operador/mensalidades?baixa=1");
}

export async function cancelStoreFee(formData: FormData) {
  const context = await requireOperatorAction();
  const id = z.uuid().safeParse(field(formData, "fee_id"));
  const reason = z.string().min(3).max(300).safeParse(field(formData, "reason"));
  if (!id.success || !reason.success) redirect("/operador/mensalidades?erro=cancelamento");
  const { error } = await context.client.rpc("cancel_store_fee", { p_fee_id: id.data, p_reason: reason.data });
  if (error) redirect("/operador/mensalidades?erro=cancelamento");
  revalidatePath("/operador/mensalidades");
  redirect("/operador/mensalidades?cancelado=1");
}

const percentToBps = (value: string) => {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value);
  if (!match) return Number.NaN;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bps <= 10000 ? bps : Number.NaN;
};
/** Operator sets the CredMaisPay commission and the store monthly fee. */
export async function savePlatformFees(formData: FormData) {
  const context = await requireOperatorAction("admin");
  const commission = percentToBps(field(formData, "commission_percent"));
  const fee = parseMoneyCents(field(formData, "monthly_fee"));
  const setup = parseMoneyCents(field(formData, "setup_fee"));
  const trialDays = Number(field(formData, "trial_days"));
  const blockDays = Number(field(formData, "setup_block_days"));
  const effectiveOn = z.iso.date().safeParse(field(formData, "effective_on"));
  if (!effectiveOn.success || !Number.isInteger(commission) || !Number.isInteger(fee) || !Number.isInteger(setup) || !Number.isInteger(trialDays) || trialDays < 0 || trialDays > 365
    || !Number.isInteger(blockDays) || blockDays < 0 || blockDays > 90) {
    redirect("/operador/configuracoes/tarifas?erro=tarifas");
  }
  await requireFreshMfa(context.client, "/operador/configuracoes/tarifas");
  const { data, error } = await context.client.rpc("set_platform_fees", { p_commission_rate_bps: commission, p_monthly_fee_cents: fee, p_setup_fee_cents: setup, p_trial_days: trialDays, p_setup_block_days: blockDays, p_effective_on: effectiveOn.data });
  if (error) redirect("/operador/configuracoes/tarifas?erro=tarifas");
  if (data === "awaiting_second") redirect("/operador/financeiro/aprovacoes?resultado=solicitada");
  if (data === "protected_terms" || data === "scheduled_exists") redirect(`/operador/configuracoes/tarifas?erro=${data}`);
  revalidatePath("/operador/configuracoes", "layout");
  redirect("/operador/configuracoes/tarifas?tarifas=1");
}

/** Operator sets the CredMaisPay contact printed on the carnet (beneficiary of the boletos). */
export async function saveBeneficiaryContact(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership!.operator_role, "admin")) redirect("/acesso-negado");
  const parsed = z.object({
    legalName: z.string().max(180),
    cnpj: z.string().transform(normalizeCnpj).refine((input) => input === "" || isValidCnpj(input)),
    phone: z.string().max(30),
    email: z.union([z.email(), z.literal("")]),
    address: z.string().max(300),
  }).safeParse({ legalName: field(formData, "legal_name"), cnpj: field(formData, "cnpj"), phone: field(formData, "phone"), email: field(formData, "email").toLowerCase(), address: field(formData, "address") });
  if (!parsed.success) redirect("/operador/configuracoes/contato?erro=contato");
  const { error } = await context.client.rpc("set_beneficiary_contact", { p_legal_name: parsed.data.legalName, p_cnpj: parsed.data.cnpj, p_phone: parsed.data.phone, p_email: parsed.data.email, p_address: parsed.data.address });
  if (error) redirect("/operador/configuracoes/contato?erro=contato");
  revalidatePath("/operador/configuracoes", "layout");
  revalidatePath("/crediario/carnes/[saleId]", "page");
  redirect("/operador/configuracoes/contato?contato=1");
}

/** Operator sets fine, monthly interest and the reminder schedule. */
export async function saveCollectionPolicy(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership!.operator_role, "admin")) redirect("/acesso-negado");
  const toBps = (input: string) => {
    const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(input.trim());
    return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : Number.NaN;
  };
  const fee = toBps(field(formData, "late_fee_percent"));
  const interest = toBps(field(formData, "late_interest_percent"));
  const before = Number(field(formData, "reminder_days_before") || "0");
  const after = field(formData, "overdue_reminder_days").split(/[,;\s]+/).filter(Boolean).map(Number);
  if (!Number.isInteger(fee) || fee < 0 || fee > 200 || !Number.isInteger(interest) || interest < 0 || interest > 100
    || !Number.isInteger(before) || before < 0 || before > 10
    || after.length > 5 || after.some((days) => !Number.isInteger(days) || days < 1 || days > 60)) {
    redirect("/operador/configuracoes/cobranca?erro=cobranca");
  }
  await requireFreshMfa(context.client, "/operador/configuracoes/cobranca");
  const { data, error } = await context.client.rpc("set_collection_policy", { p_late_fee_bps: fee, p_late_interest_monthly_bps: interest, p_reminder_days_before: before, p_overdue_reminder_days: after });
  if (error) redirect("/operador/configuracoes/cobranca?erro=cobranca");
  if (data === "awaiting_second") redirect("/operador/financeiro/aprovacoes?resultado=solicitada");
  revalidatePath("/operador/configuracoes", "layout");
  revalidatePath("/operador/vencidas");
  redirect("/operador/configuracoes/cobranca?cobranca=1");
}
