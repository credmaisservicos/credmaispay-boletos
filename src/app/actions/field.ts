"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FinancialState } from "@/lib/actions/action-state";
import { getAccessContext } from "@/lib/auth/access";
import { findOrInviteUser } from "@/lib/auth/invite";
import { buyerCompanyFieldsFromForm, parseBuyerCompany } from "@/lib/billing/buyer-company";
import { sendCustomerMessage } from "@/lib/messages/welcome";
import { operatorCan } from "@/lib/operator/permissions";
import { isPreviewMode } from "@/lib/preview/client";
import { fieldReceiptCookie } from "@/lib/security/field-receipt.mjs";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { parseMoneyCents } from "@/lib/ui/money";
import { calendarBirthDate } from "@/lib/validation/customer-birth-date";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};
/** Optional money field: "" when empty or zero, cents as text when valid, null when something invalid was typed. */
const cents = (value: string) => {
  if (!value) return "";
  const parsed = parseMoneyCents(value);
  if (!Number.isFinite(parsed)) return null;
  return parsed > 0 ? String(parsed) : "";
};
/** "5" or "2,5" (percent) to basis points; NaN when invalid. */
const percentBps = (value: string) => {
  const match = /^(\d{1,2})(?:[.,](\d{1,2}))?$/.exec(value || "0");
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : Number.NaN;
};

const formSchema = z.object({
  store: z.string().regex(/^[a-z0-9-]{2,80}$/),
  full_name: z.string().min(5).max(180).refine((value) => value.includes(" ")),
  cpf: z.string().regex(/^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/),
  birth_date: calendarBirthDate.or(z.literal("")),
  phone: z.string().transform((value) => value.replace(/\D/g, "")).refine((value) => value.length >= 10 && value.length <= 11),
  email: z.email().max(254).or(z.literal("")),
});

const submissionResultSchema = z.object({
  id: z.uuid().nullish(),
  error: z.string().nullish(),
  store_name: z.string().max(120).nullish(),
});

/** Field agent sends the credit form for a customer to a partner store. The database checks the agent, store, CPF and limits. */
/** Errors come back to the form with the typed values, so nothing has to be typed again. */
export type FieldFormState = { error?: string; values?: Record<string, string> };

async function persistFieldForm(formData: FormData, expectedAgent?: string): Promise<FieldFormState & { receipt?: string }> {
  const context = await getAccessContext();
  if (expectedAgent !== undefined && (context?.user.id !== expectedAgent || !context?.membership?.active || context.membership.role !== "field_agent")) return { error: "sessao" };
  if (!context?.membership?.active || context.membership.role !== "field_agent") redirect("/entrar");
  const values = Object.fromEntries([...formData.entries()].filter(([key, item]) => typeof item === "string" && !key.startsWith("$")).map(([key, item]) => [key, String(item).slice(0, key === "buyer_address" ? 300 : key === "email" ? 254 : 200)]));
  const parsed = formSchema.safeParse({
    store: field(formData, "store"), full_name: field(formData, "full_name"), cpf: field(formData, "cpf"),
    birth_date: field(formData, "birth_date"), phone: field(formData, "phone"), email: field(formData, "email").toLowerCase(),
  });
  if (!parsed.success) return { error: String(parsed.error.issues[0]?.path[0] ?? "dados"), values };
  if (field(formData, "consent") !== "yes") return { error: "consent", values };
  const token = field(formData, "submission_token");
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return { error: "submission_token", values };
  const company = parseBuyerCompany(buyerCompanyFieldsFromForm(formData));
  if (!company.ok) return { error: company.field, values };
  const income = company.value ? "" : cents(field(formData, "monthly_income"));
  const amount = cents(field(formData, "amount"));
  if (income === null) return { error: "monthly_income", values };
  if (amount === null) return { error: "amount", values };
  const data = parsed.data;
  let result: unknown;
  try {
    const response = await context.client.rpc("submit_field_pre_application", {
      p_slug: data.store,
      p_token_hash: createHash("sha256").update(token).digest("hex"),
      p_data: {
        consent: true, full_name: data.full_name.replace(/\s+/g, " ").trim(), cpf: data.cpf.replace(/\D/g, ""), birth_date: data.birth_date, phone: data.phone, email: data.email.toLowerCase(),
        postal_code: field(formData, "postal_code").slice(0, 12).replace(/\D/g, ""), address_line: field(formData, "address_line").slice(0, 180),
        address_number: field(formData, "address_number").slice(0, 30), address_complement: field(formData, "address_complement").slice(0, 100),
        neighborhood: field(formData, "neighborhood").slice(0, 100), city: field(formData, "city").slice(0, 100),
        state: /^[A-Za-z]{2}$/.test(field(formData, "state")) ? field(formData, "state").toUpperCase() : "",
        occupation: company.value ? "" : field(formData, "occupation").slice(0, 120), monthly_income_cents: income,
        product: field(formData, "product").slice(0, 200), amount_cents: amount,
        ...(company.value ? { buyer_company: company.value } : {}),
      },
    });
    if (response.error) return { error: "envio", values };
    result = response.data;
  } catch {
    return { error: "envio", values };
  }
  const parsedResult = submissionResultSchema.safeParse(result);
  if (!parsedResult.success) return { error: "envio", values };
  const outcome = parsedResult.data;
  if (outcome.error || !outcome.id) return { error: outcome.error || "envio", values };
  const first = data.full_name.split(" ")[0];
  const reply = `Olá, ${first}! Recebemos sua ficha para comprar no crediário da ${outcome.store_name ?? "loja"}. A loja vai entrar em contato. CredCompras`;
  // Automated tests use names ending in "QA". Reserve notices at most once, including after an unconfirmed submission.
  if (!/QA$/.test(data.full_name)) {
    try {
      const claim = await context.client.rpc("claim_field_ficha_confirmation", { p_id: outcome.id });
      if (!claim.error && claim.data === true) {
        await sendCustomerMessage({ phone: data.phone, email: data.email || null, whatsappText: reply, emailSubject: "Recebemos sua ficha", emailText: reply, emailTitle: "Ficha recebida", emailTone: "good", idempotencyKey: `credmaispay-ficha-${outcome.id}` });
      }
    } catch { /* Notification failure does not change an accepted ficha or its receipt. */ }
  }
  (await cookies()).set(fieldReceiptCookie(context.user.id, outcome.id, token));
  revalidatePath("/rua");
  return { receipt: outcome.id };
}

/** Ends every other session of the signed-in street team member; this one stays signed in. */
export async function signOutOtherFieldDevices() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "field_agent") redirect("/entrar");
  const { error } = await context.client.auth.signOut({ scope: "others" });
  redirect(error ? "/rua/conta?sessoes=erro" : "/rua/conta?sessoes=1");
}

export async function submitFieldForm(_previous: FieldFormState, formData: FormData): Promise<FieldFormState> {
  const result = await persistFieldForm(formData);
  if (result.receipt) redirect(`/rua/nova?referencia=${result.receipt}`);
  return result;
}

export async function submitQueuedFieldForm(agentId: string, formData: FormData): Promise<FieldFormState & { receipt?: string }> {
  if (!z.uuid().safeParse(agentId).success) return { error: "sessao" };
  return persistFieldForm(formData, agentId);
}

async function requireOperatorWith(permission: "admin" | "finance") {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, permission)) redirect("/acesso-negado");
  return context;
}

/** Admin adds (invites by e-mail) or changes a coordinator or seller. The database re-checks admin. */
export async function saveFieldAgent(formData: FormData) {
  const context = await requireOperatorWith("admin");
  const kind = z.enum(["coordinator", "seller"]).safeParse(field(formData, "kind"));
  const rate = percentBps(field(formData, "rate").replace("%", ""));
  const override = percentBps(field(formData, "override").replace("%", ""));
  const name = field(formData, "full_name");
  const coordinator = field(formData, "coordinator_id");
  // Validated with everything else, before anything is saved (it used to be checked after the agent was written).
  const sellerRate = kind.success && kind.data === "coordinator" ? percentBps(field(formData, "seller_rate").replace("%", "")) : 0;
  if (!kind.success || !Number.isFinite(rate) || rate > 3000 || !Number.isFinite(override) || override > 3000 || name.length < 3 || name.length > 120
    || !Number.isFinite(sellerRate) || sellerRate > 3000
    || (kind.data === "seller" && !z.uuid().safeParse(coordinator).success)) redirect("/operador/rua?erro=dados");
  let userId = field(formData, "user_id");
  if (!z.uuid().safeParse(userId).success) {
    const email = z.email().safeParse(field(formData, "email").toLowerCase());
    if (!email.success) redirect("/operador/rua?erro=dados");
    const { data: mfaRequired, error: mfaError } = await context.client.rpc("operator_mfa_required");
    if (mfaError || typeof mfaRequired !== "boolean") redirect("/operador/rua?erro=configuracao");
    if (mfaRequired) redirect("/operador/rua?erro=mfa");
    const admin = createSupabaseAdminClient();
    if (!admin) redirect("/operador/rua?erro=configuracao");
    const invited = await findOrInviteUser(admin, email.data, "store");
    if (!invited.ok) redirect(`/operador/rua?erro=${invited.reason === "email" ? "envio" : "convite"}`);
    userId = invited.userId;
  }
  const { error } = await context.client.rpc("set_field_agent", {
    p_user_id: userId, p_kind: kind.data, p_coordinator_id: kind.data === "seller" ? coordinator : null, p_full_name: name,
    p_phone: field(formData, "phone"), p_rate_bps: rate, p_override_bps: kind.data === "coordinator" ? override : 0,
    p_active: field(formData, "active") !== "false",
  });
  if (error) redirect(`/operador/rua?erro=${error.message.includes("explicit reassignment") ? "transferencia" : error.message.includes("another panel") ? "outro-painel" : error.message.includes("team change") ? "equipe" : "salvar"}`);
  if (kind.data === "coordinator") {
    const { error: rateError } = await context.client.rpc("set_field_seller_rate", { p_coordinator_id: userId, p_rate_bps: sellerRate });
    if (rateError) redirect("/operador/rua?erro=salvar");
  }
  revalidatePath("/operador/rua");
  redirect("/operador/rua?salvo=1");
}

/** Coordinator adds (invites by e-mail) or turns on/off a seller of the own team. The database checks the team. */
export async function coordinatorSaveSeller(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "field_agent") redirect("/entrar");
  const name = field(formData, "full_name");
  if (name.length < 3 || name.length > 120) redirect("/rua?equipe=dados");
  let userId = field(formData, "user_id");
  if (!z.uuid().safeParse(userId).success) {
    const email = z.email().safeParse(field(formData, "email").toLowerCase());
    if (!email.success) redirect("/rua?equipe=dados");
    // Only a coordinator may invite: checked here before the admin client, and again by the database.
    const { data: me } = await context.client.from("field_agents").select("kind").eq("user_id", context.user.id).maybeSingle();
    if (me?.kind !== "coordinator") redirect("/rua?equipe=erro");
    const admin = createSupabaseAdminClient();
    if (!admin) redirect("/rua?equipe=erro");
    const invited = await findOrInviteUser(admin, email.data, "store");
    if (!invited.ok) redirect("/rua?equipe=erro");
    userId = invited.userId;
  }
  const { error } = await context.client.rpc("coordinator_save_seller", { p_user_id: userId, p_full_name: name, p_phone: field(formData, "phone"), p_active: field(formData, "active") !== "false" });
  if (error) redirect(`/rua?equipe=${error.message.includes("another panel") ? "outro" : "erro"}`);
  revalidatePath("/rua");
  redirect("/rua?equipe=ok");
}

const commissionSettingsPath = "/operador/configuracoes/comissoes-rua";

export async function saveFieldCommissionPolicy(formData: FormData) {
  const context = await requireOperatorWith("admin");
  if (context.membership?.operator_role !== "admin") redirect("/acesso-negado");
  const event = z.enum(["accepted", "entry_paid", "first_installment"]).safeParse(field(formData, "release_event"));
  const days = z.enum(["0", "7", "15", "30"]).safeParse(field(formData, "delay_days"));
  const cancellation = z.enum(["review", "retain", "recovery_due"]).safeParse(field(formData, "cancellation"));
  if (!event.success || !days.success || !cancellation.success) redirect(`${commissionSettingsPath}?erro=1`);
  const { error } = await context.client.rpc("set_field_commission_policy", {
    p_event: event.data, p_days: Number(days.data), p_cancellation: cancellation.data,
  });
  if (error) redirect(`${commissionSettingsPath}?erro=1`);
  for (const path of [commissionSettingsPath, "/operador/rua", "/rua/comissoes"]) revalidatePath(path);
  redirect(`${commissionSettingsPath}?salvo=1`);
}

export async function decideFieldCommissionCancellation(_previous: FinancialState, formData: FormData): Promise<FinancialState> {
  const context = await requireOperatorWith("admin");
  if (context.membership?.operator_role !== "admin") return { error: "A decisão é reservada ao administrador." };
  const id = z.uuid().safeParse(field(formData, "id"));
  const result = z.enum(["review", "retain", "recovery_due", "recovered"]).safeParse(field(formData, "outcome"));
  const reason = field(formData, "reason");
  if (!id.success || !result.success || reason.length < 3 || reason.length > 300 || field(formData, "confirm") !== "yes") {
    return { error: "Selecione a decisão, informe o motivo e confirme." };
  }
  const { error } = await context.client.rpc("resolve_field_commission_cancellation", { p_id: id.data, p_outcome: result.data, p_note: reason });
  if (error) return { error: "A comissão mudou ou a venda não está cancelada. Atualize a página." };
  revalidatePath("/operador/rua");
  revalidatePath("/rua/comissoes");
  return { success: "Decisão registrada na auditoria da comissão." };
}

export async function reassignFieldSeller(_previous: FinancialState, formData: FormData): Promise<FinancialState> {
  if (await isPreviewMode()) return { error: "A prévia não grava alterações. Entre no ambiente conectado para concluir." };
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "admin")) {
    return { error: "Seu perfil não permite esta alteração." };
  }
  const id = z.uuid().safeParse(field(formData, "id"));
  const coordinator = z.uuid().safeParse(field(formData, "coordinator_id"));
  const previous = z.uuid().safeParse(field(formData, "previous_coordinator"));
  const reason = field(formData, "reason");
  if (!id.success || !coordinator.success || !previous.success || reason.length < 3 || reason.length > 300 || field(formData, "confirm") !== "yes") {
    return { error: "Confira os dados, informe o motivo e marque a confirmação." };
  }
  const { error } = await context.client.rpc("reassign_field_seller", {
    p_id: id.data,
    p_coordinator_id: coordinator.data,
    p_previous_coordinator: previous.data,
    p_reason: reason,
  });
  if (error) return { error: "A alteração não foi salva. O registro pode ter mudado ou estar em situação incompatível. Atualize a página e confira os dados." };
  for (const path of ["/operador/cobrancas", "/operador/cobrancas/lembretes", "/operador/cobranca-hoje", "/operador/vencidas", "/operador/mensalidades", "/operador/conciliacao", "/operador/repasses", "/operador/rua", "/loja/mensalidade", "/rua"]) revalidatePath(path);
  revalidatePath("/operador/solicitacoes/[id]", "page");
  revalidatePath("/loja/solicitacoes/[id]", "page");
  revalidatePath("/crediario/carnes/[id]", "page");
  return { success: "Alteração salva e registrada no histórico." };
}

/** Finance records the exact available amount already paid outside the system. */
export async function payFieldCommissions(formData: FormData) {
  const context = await requireOperatorWith("finance");
  const agent = z.uuid().safeParse(field(formData, "agent_id"));
  const total = Number(field(formData, "total_cents"));
  if (!agent.success || !Number.isSafeInteger(total) || total <= 0 || field(formData, "confirm") !== "yes") redirect("/operador/rua?erro=confirmar");
  const reference = field(formData, "payment_reference");
  if (reference.length < 3 || reference.length > 130) redirect("/operador/rua?erro=confirmar");
  const { error } = await context.client.rpc("pay_field_commissions_with_reference", { p_agent_id: agent.data, p_expected_total_cents: total, p_reference: reference });
  if (error) redirect("/operador/rua?erro=pagar");
  revalidatePath("/operador/rua");
  revalidatePath("/rua/comissoes");
  redirect("/operador/rua?pago=1");
}
