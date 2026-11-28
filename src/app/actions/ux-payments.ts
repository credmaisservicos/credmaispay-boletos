"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { parseMoneyCents } from "@/lib/ui/money";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const percentToBps = (value: string) => {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value);
  if (!match) return Number.NaN;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bps <= 10000 ? bps : Number.NaN;
};

/** Operator administrator only; the database checks the same rule again. */
async function operatorAdmin() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || context.membership.operator_role !== "admin") redirect("/acesso-negado");
  return context;
}

/** Admin turns the daily grouped payouts on or off and sets the minimum amount of a grouped transfer. */
export async function savePayoutBatching(formData: FormData) {
  const context = await operatorAdmin();
  const minCents = field(formData, "min_reais") ? parseMoneyCents(field(formData, "min_reais")) : 0;
  if (!Number.isSafeInteger(minCents) || minCents < 0 || minCents > 10_000_000) redirect("/operador/configuracoes/repasses?erro=repasse");
  const { error } = await context.client.rpc("set_payout_batching", { p_enabled: formData.get("enabled") === "on", p_min_cents: minCents });
  if (error) redirect("/operador/configuracoes/repasses?erro=repasse");
  revalidatePath("/operador/configuracoes", "layout");
  redirect("/operador/configuracoes/repasses?repasse=1");
}

export async function saveDualApprovalLimit(formData: FormData) {
  const { client } = await operatorAdmin();
  const path = "/operador/configuracoes/repasses";
  const value = field(formData, "approval_limit");
  const cents = value ? parseMoneyCents(value) : null;
  if (cents !== null && (!Number.isSafeInteger(cents) || cents < 0 || cents > 99_999_999_999)) {
    redirect(`${path}?erro=limite-aprovacao`);
  }
  await requireFreshMfa(client, path);
  const { error } = await client.rpc("set_dual_approval_limit", { p_limit_cents: cents });
  if (error) redirect(`${path}?erro=limite-aprovacao`);
  revalidatePath(path);
  revalidatePath("/operador/repasses");
  redirect(`${path}?limite=1`);
}

export async function savePayoutAutoLimit(formData: FormData) {
  const { client } = await operatorAdmin();
  const path = "/operador/configuracoes/repasses";
  const value = field(formData, "payout_auto_limit");
  const cents = value ? parseMoneyCents(value) : null;
  if (cents !== null && (!Number.isSafeInteger(cents) || cents < 1 || cents > 99_999_999_999)) {
    redirect(`${path}?erro=repasse-automatico`);
  }
  await requireFreshMfa(client, path);
  const { error } = await client.rpc("set_payout_auto_limit", { p_limit_cents: cents });
  if (error) redirect(`${path}?erro=repasse-automatico`);
  revalidatePath(path);
  revalidatePath("/operador/repasses");
  redirect(`${path}?automatico=1`);
}

/** Admin sets the fixed rules of the agreement offers shown in the customer app. */
export async function saveAgreementOfferRules(formData: FormData) {
  const context = await operatorAdmin();
  const maxInstallments = Number(field(formData, "max_installments"));
  const minPartCents = parseMoneyCents(field(formData, "min_part_reais"));
  const maxOverdueDays = Number(field(formData, "max_overdue_days"));
  const discountBps = percentToBps(field(formData, "discount_percent") || "0");
  if (!Number.isInteger(maxInstallments) || maxInstallments < 2 || maxInstallments > 24 || !Number.isSafeInteger(minPartCents) || minPartCents < 100 || minPartCents > 10_000_000
    || !Number.isInteger(maxOverdueDays) || maxOverdueDays < 1 || maxOverdueDays > 720 || !Number.isInteger(discountBps)) {
    redirect("/operador/configuracoes/ofertas?erro=ofertas");
  }
  const { error } = await context.client.rpc("set_agreement_offer_rules", {
    p_enabled: formData.get("enabled") === "on", p_max_installments: maxInstallments, p_min_part_cents: minPartCents,
    p_max_overdue_days: maxOverdueDays, p_discount_bps: discountBps,
  });
  if (error) redirect("/operador/configuracoes/ofertas?erro=ofertas");
  revalidatePath("/operador/configuracoes", "layout");
  redirect("/operador/configuracoes/ofertas?ofertas=1");
}

/** Customer asks for one of the ready agreement offers (session, ownership and rules checked by the database). */
export async function requestAgreementOffer(formData: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const count = Number(field(formData, "count"));
  const back = field(formData, "back") === "compra" && saleId.success ? `/cliente/compras/${saleId.data}` : "/cliente/inicio";
  if (!saleId.success || !Number.isInteger(count) || count < 2 || count > 24) redirect(`${back}?oferta=invalid_option`);
  const result = await customerRpc<string>("customer_request_agreement_offer", { p_token: token, p_sale_id: saleId.data, p_count: count });
  revalidatePath(back);
  redirect(`${back}?oferta=${encodeURIComponent(result ?? "erro")}`);
}
