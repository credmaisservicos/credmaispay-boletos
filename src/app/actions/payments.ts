"use server";

import { documentedManualPayment } from "@/lib/billing/manual-payment-methods";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { operatorCan } from "@/lib/operator/permissions";
import { operatorStoreHref, storeDirectoryQuery } from "@/lib/operator/store-directory.mjs";
import { storeCan } from "@/lib/store/permissions";
import { operatorReturnTo } from "@/lib/ui/return-path";
import { ENTRY_METHODS, issueEntryCharge } from "@/lib/bank/entry-charge";
import { startEntryAuthorization } from "@/lib/bank/pix-automatic";
import { prepareManualWriteoff, releaseManualWriteoff } from "@/lib/bank/manual-writeoff";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};

/** Generates (or replaces an expired) entry Pix charge. Store members and operators only. */
export async function createEntryCharge(formData: FormData) {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !role) redirect("/acesso-negado");
  if (role === "operator") {
    if (!operatorCan(context.membership!.operator_role, "credit")
      && !operatorCan(context.membership!.operator_role, "finance")) redirect("/acesso-negado");
  } else if (!context.membership?.store_id || !["store_admin", "store_staff"].includes(role)
    || !storeCan(context.membership, "vendas_concluir")) redirect("/acesso-negado");
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  if (!saleId.success || !applicationId.success) redirect(role === "operator" ? "/operador/fila" : "/loja/solicitacoes");
  const back = role === "operator" ? `/operador/solicitacoes/${applicationId.data}` : `/loja/solicitacoes/${applicationId.data}`;
  if (role !== "operator") {
    const { data: blocked, error: blockedError } = await context.client.rpc("store_billing_block", { p_store_id: null });
    if (blockedError || typeof blocked !== "boolean") redirect("/loja/mensalidade?erro=verificacao");
    if (blocked === true) redirect("/loja/mensalidade?bloqueado=1");
  }
  const method = ENTRY_METHODS.find((item) => item === field(formData, "method")) ?? "customer_pix";
  const result = field(formData, "method") === "pix_auto" ? await startEntryAuthorization(context.client, saleId.data) : await issueEntryCharge(context.client, saleId.data, method);
  revalidatePath(back);
  redirect(result === "created" || result === "active" ? `${back}?entrada=1` : `${back}?erro=entrada-${result}`);
}

const destinationSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("transfer"), destination: z.uuid(), keyType: z.literal("") }),
  z.object({ method: z.literal("pix"), destination: z.string().min(2).max(140), keyType: z.enum(["CPF", "CNPJ", "EMAIL", "PHONE", "RANDOM"]) }),
]);

/** Operator sets where a store receives its payouts. */
export async function setStorePayoutDestination(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "admin")) redirect("/acesso-negado");
  const storeId = z.uuid().safeParse(field(formData, "store_id"));
  if (!storeId.success) redirect("/operador/lojas");
  const voltar = storeDirectoryQuery(formData.get("voltar"));
  const accountError = operatorStoreHref(storeId.data, { erro: "repasse", voltar }, "#conta");
  const parsed = destinationSchema.safeParse({ method: field(formData, "payout_method"), destination: field(formData, "payout_destination"), keyType: field(formData, "payout_pix_key_type") });
  if (!parsed.success) redirect(accountError);
  await requireFreshMfa(context.client, operatorStoreHref(storeId.data, { voltar }, "#conta"));
  const { error } = await context.client.rpc("set_store_payout_destination", {
    p_store_id: storeId.data,
    p_method: parsed.data.method,
    p_destination: parsed.data.destination,
    p_pix_key_type: parsed.data.method === "pix" ? parsed.data.keyType : null,
  });
  if (error?.code === "P0D01") redirect(operatorStoreHref(storeId.data, { aba: "config", erro: "repasse-em-envio", voltar }, "#conta"));
  if (error) redirect(accountError);
  revalidatePath(`/operador/lojas/${storeId.data}`);
  redirect(operatorStoreHref(storeId.data, { repasse: "1", voltar }, "#conta"));
}

/** Finance approves a store advance; the payout worker then transfers it through Asaas. */
export async function approveStoreAdvance(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "finance")) redirect("/acesso-negado");
  const id = z.uuid().safeParse(field(formData, "payout_id"));
  if (!id.success) redirect("/operador/repasses?erro=antecipacao");
  await requireFreshMfa(context.client, "/operador/repasses");
  const { data, error } = await context.client.rpc("approve_store_advance", { p_payout_id: id.data });
  if (error) redirect("/operador/repasses?erro=antecipacao");
  revalidatePath("/operador/repasses");
  if (data === "awaiting_second") redirect("/operador/repasses?antecipacao=aguardando");
  if (data === "own_request") redirect("/operador/repasses?erro=aprovar-propria");
  if (data === "changed") redirect("/operador/repasses?erro=antecipacao-alterada");
  if (data !== "approved") redirect("/operador/repasses?erro=antecipacao");
  redirect("/operador/repasses?antecipacao=aprovada");
}

/** Operator puts a failed or stuck payout back in the queue (same idempotency key). */
export async function retryStorePayout(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "finance")) redirect("/acesso-negado");
  const fromReconciliation = field(formData, "return_to") === "conciliacao";
  const failed = fromReconciliation ? "/operador/conciliacao?erro=reconsulta" : "/operador/repasses?erro=1";
  const id = z.uuid().safeParse(field(formData, "payout_id"));
  if (!id.success) redirect(failed);
  const { error } = await context.client.rpc("retry_store_payout", { p_payout_id: id.data });
  if (error) redirect(failed);
  revalidatePath("/operador/repasses");
  const { data: payout } = await context.client.from("store_payouts").select("status").eq("id", id.data).maybeSingle();
  if (payout?.status === "awaiting_approval") redirect("/operador/repasses?antecipacao=revisar-destino#a-aprovar");
  // From the reconciliation list the operator stays there (the retried item leaves the list).
  if (fromReconciliation) { revalidatePath("/operador/conciliacao"); redirect("/operador/conciliacao"); }
  redirect("/operador/repasses?reenviado=1");
}


const manualPaymentSchema = z.object({
  paidOn: z.iso.date(),
  note: z.string().max(300),
});

/** Operator records an installment paid outside the bank integration (manual write-off). */
export async function markInstallmentPaid(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "finance")) redirect("/acesso-negado");
  const requested = field(formData, "return_to");
  const back = (flag: string) => operatorReturnTo(requested, "/operador/vencidas", flag);
  const id = z.uuid().safeParse(field(formData, "installment_id"));
  const note = documentedManualPayment(field(formData, "method"), field(formData, "reason"), field(formData, "evidence"));
  const parsed = manualPaymentSchema.safeParse({ paidOn: field(formData, "paid_on"), note: note ?? "" });
  if (!id.success || !parsed.success || !note) redirect(back("erro=baixa").href);
  const receivedRaw = field(formData, "received").replace(",", ".");
  const received = receivedRaw ? (/^\d{1,9}(\.\d{1,2})?$/.test(receivedRaw) ? Math.round(Number(receivedRaw) * 100) : Number.NaN) : null;
  if (received !== null && (!Number.isSafeInteger(received) || received <= 0)) redirect(back("erro=baixa").href);
  await requireFreshMfa(context.client, back("baixa=1").path);
  const reservationId = await prepareManualWriteoff("installment", id.data, parsed.data.paidOn, received, context.client, parsed.data.note);
  if (reservationId && typeof reservationId !== "string" && reservationId.status === "awaiting_second") redirect("/operador/financeiro/aprovacoes?resultado=solicitada");
  if (typeof reservationId !== "string") redirect(back("erro=baixa").href);
  let error: { message: string } | null = null;
  try {
    ({ error } = await context.client.rpc("mark_installment_paid", { p_installment_id: id.data, p_paid_on: parsed.data.paidOn, p_note: parsed.data.note || null, p_received_cents: received, p_reservation_id: reservationId }));
  } catch { await releaseManualWriteoff(reservationId); redirect(back("erro=baixa").href); }
  if (error) await releaseManualWriteoff(reservationId);
  if (error) redirect(back("erro=baixa").href);
  revalidatePath(back("baixa=1").path);
  revalidatePath("/operador/repasses");
  redirect(back("baixa=1").href);
}

/** Operator records the sale entry as received outside the Pix charge. */
export async function markEntryPaid(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "finance")) redirect("/acesso-negado");
  const requested = field(formData, "return_to");
  const back = (flag: string) => operatorReturnTo(requested, "/operador/vencidas", flag);
  const id = z.uuid().safeParse(field(formData, "sale_id"));
  const note = documentedManualPayment(field(formData, "method"), field(formData, "reason"), field(formData, "evidence"));
  const parsed = manualPaymentSchema.safeParse({ paidOn: field(formData, "paid_on"), note: note ?? "" });
  if (!id.success || !parsed.success || !note) redirect(back("erro=baixa").href);
  await requireFreshMfa(context.client, back("baixa=1").path);
  const reservationId = await prepareManualWriteoff("entry", id.data, parsed.data.paidOn, null, context.client, parsed.data.note);
  if (reservationId && typeof reservationId !== "string" && reservationId.status === "awaiting_second") redirect("/operador/financeiro/aprovacoes?resultado=solicitada");
  if (typeof reservationId !== "string") redirect(back("erro=baixa").href);
  let error: { message: string } | null = null;
  try {
    ({ error } = await context.client.rpc("mark_entry_paid", { p_sale_id: id.data, p_paid_on: parsed.data.paidOn, p_note: parsed.data.note || null, p_reservation_id: reservationId }));
  } catch { await releaseManualWriteoff(reservationId); redirect(back("erro=baixa").href); }
  if (error) await releaseManualWriteoff(reservationId);
  if (error) redirect(back("erro=baixa").href);
  revalidatePath(back("baixa=1").path);
  revalidatePath("/operador/repasses");
  redirect(back("baixa=1").href);
}

export async function approveManualPayment(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "finance")) redirect("/acesso-negado");
  const back = "/operador/financeiro/aprovacoes";
  const requestId = z.uuid().safeParse(field(formData, "approval_id"));
  if (!requestId.success) redirect(`${back}?erro=changed`);
  await requireFreshMfa(context.client, back);
  const { data, error } = await context.client.rpc("manual_payment_approval", { p_id: requestId.data });
  const saved = z.object({
    kind: z.enum(["installment", "entry", "agreement_installment"]),
    object_id: z.uuid(), application_id: z.uuid(), paid_on: z.iso.date(),
    received_cents: z.number().int().positive().nullable(), note: z.string().max(300).nullable(),
  }).safeParse(data);
  if (error || !saved.success) redirect(`${back}?erro=changed`);
  const item = saved.data;
  const reservation = await prepareManualWriteoff(item.kind, item.object_id, item.paid_on, item.received_cents, context.client, item.note, requestId.data);
  if (typeof reservation !== "string") redirect(`${back}?erro=${reservation?.status ?? "unavailable"}`);
  const params = { p_reservation_id: reservation, p_paid_on: item.paid_on, p_note: item.note };
  let failed = false;
  try {
    const result = item.kind === "entry"
      ? await context.client.rpc("mark_entry_paid", { ...params, p_sale_id: item.object_id })
      : item.kind === "installment"
        ? await context.client.rpc("mark_installment_paid", { ...params, p_installment_id: item.object_id, p_received_cents: item.received_cents })
        : await context.client.rpc("mark_agreement_installment_paid", { ...params, p_id: item.object_id, p_received_cents: item.received_cents });
    failed = Boolean(result.error);
  } catch { failed = true; }
  if (failed) {
    await releaseManualWriteoff(reservation).catch(() => undefined);
    redirect(`${back}?erro=unavailable`);
  }
  revalidatePath(back);
  revalidatePath(`/operador/solicitacoes/${item.application_id}`);
  revalidatePath("/operador/vencidas");
  revalidatePath("/operador/repasses");
  redirect(`${back}?resultado=aplicada`);
}
