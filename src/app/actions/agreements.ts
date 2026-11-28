"use server";

import { notifyProposal } from "@/app/actions/wave2";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { documentedManualPayment } from "@/lib/billing/manual-payment-methods";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { operatorCan } from "@/lib/operator/permissions";
import { prepareManualWriteoff, releaseManualWriteoff } from "@/lib/bank/manual-writeoff";
import { closeAgreementCharges, prepareAgreementBoletos } from "@/lib/bank/agreement-boletos";

export type AgreementState = { message?: string };

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};
const moneyCents = (input: string) => {
  const value = input.replace(",", ".");
  return value === "" ? 0 : /^\d{1,9}(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : Number.NaN;
};
const percentBps = (input: string) => {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(input || "0");
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : Number.NaN;
};

async function requireOperatorAction() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  return context;
}

/** Operator creates a renegotiation; the database recomputes the debt and the store share. */
export async function createAgreement(_previous: AgreementState, formData: FormData): Promise<AgreementState> {
  const context = await requireOperatorAction();
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  const ids = formData.getAll("installment_ids").map(String);
  const installmentIds = z.array(z.uuid()).min(1).max(48).safeParse(ids);
  const discount = percentBps(field(formData, "discount_percent"));
  const entry = moneyCents(field(formData, "entry"));
  const count = Number(field(formData, "installment_count"));
  const firstDue = z.iso.date().safeParse(field(formData, "first_due_on"));
  const note = field(formData, "note").slice(0, 300);
  if (!saleId.success || !applicationId.success) return { message: "Venda inválida." };
  if (!installmentIds.success) return { message: "Selecione ao menos uma parcela em aberto." };
  if (!Number.isInteger(discount) || discount < 0 || discount > 10000) return { message: "Desconto nos encargos entre 0% e 100%." };
  if (!Number.isSafeInteger(entry) || entry < 0) return { message: "Confira o valor da entrada." };
  if (!Number.isInteger(count) || count < 1 || count > 48) return { message: "Escolha de 1 a 48 parcelas." };
  if (!firstDue.success) return { message: "Informe o vencimento da primeira parcela." };
  if (field(formData, "mode") === "proposta") {
    const { error: proposalError } = await context.client.rpc("create_agreement_proposal", {
      p_sale_id: saleId.data, p_installment_ids: installmentIds.data, p_discount_bps: discount, p_entry_cents: entry, p_installment_count: count,
      p_first_due_on: firstDue.data, p_total_cents: 0, p_part_cents: 0, p_note: note || null,
    });
    if (proposalError) return { message: "Não foi possível enviar a proposta (permissão do financeiro e venda ativa)." };
    await notifyProposal(saleId.data);
    revalidatePath(`/operador/solicitacoes/${applicationId.data}`);
    redirect(`/operador/solicitacoes/${applicationId.data}?proposta=1`);
  }
  if (!operatorCan(context.membership?.operator_role, "finance")) return { message: "Somente o financeiro pode formalizar o acordo." };
  const terms = {
    p_sale_id: saleId.data, p_installment_ids: installmentIds.data, p_discount_bps: discount, p_entry_cents: entry,
    p_installment_count: count, p_first_due_on: firstDue.data,
  };
  const claim = await prepareAgreementBoletos(context.client, terms);
  if (!claim) return { message: "Acordo ainda indisponível. Confira as parcelas selecionadas e cancele ou concilie as cobranças anteriores." };
  let error;
  try {
    ({ error } = await context.client.rpc("create_agreement", {
      ...terms, p_note: note || null, p_reservation_id: claim.id,
    }));
  } catch {
    error = { code: "unknown" };
  } finally {
    await claim.release().catch(() => undefined);
  }
  if (error) {
    return { message: error.code === "22023" ? "Não foi possível criar o acordo: confira se as parcelas ainda estão em aberto, se a entrada é menor que o total, se a 1ª parcela vence em até 90 dias e se não há outro acordo ativo." : "Não foi possível criar o acordo agora." };
  }
  revalidatePath(`/operador/solicitacoes/${applicationId.data}`);
  revalidatePath(`/loja/solicitacoes/${applicationId.data}`);
  redirect(`/operador/solicitacoes/${applicationId.data}?acordo=1`);
}

export async function markAgreementInstallmentPaid(formData: FormData) {
  const context = await requireOperatorAction();
  if (!operatorCan(context.membership?.operator_role, "finance")) redirect("/acesso-negado");
  const id = z.uuid().safeParse(field(formData, "agreement_installment_id"));
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  const paidOn = z.iso.date().safeParse(field(formData, "paid_on"));
  if (!applicationId.success) redirect("/operador/solicitacoes");
  const back = `/operador/solicitacoes/${applicationId.data}`;
  const receivedRaw = field(formData, "received");
  const received = receivedRaw ? moneyCents(receivedRaw) : null;
  if (!id.success || !paidOn.success || (received !== null && (!Number.isSafeInteger(received) || received <= 0))) redirect(`${back}?erro=acordo-baixa`);
  await requireFreshMfa(context.client, back);
  const note = documentedManualPayment(field(formData, "method"), field(formData, "reason"), field(formData, "evidence"));
  if (!note) redirect(`${back}?erro=acordo-baixa`);
  const reservationId = await prepareManualWriteoff("agreement_installment", id.data, paidOn.data, received, context.client, note);
  if (reservationId && typeof reservationId !== "string" && reservationId.status === "awaiting_second") redirect("/operador/financeiro/aprovacoes?resultado=solicitada");
  if (typeof reservationId !== "string") redirect(`${back}?erro=acordo-baixa`);
  let failure: unknown;
  try {
    const { error } = await context.client.rpc("mark_agreement_installment_paid", {
      p_id: id.data, p_paid_on: paidOn.data, p_note: note,
      p_received_cents: received, p_reservation_id: reservationId,
    });
    failure = error;
  } catch { failure = true; }
  if (failure) {
    try { await releaseManualWriteoff(reservationId); } catch { /* keep the reservation until its short expiry */ }
    redirect(`${back}?erro=acordo-baixa`);
  }
  revalidatePath(back);
  revalidatePath("/operador/repasses");
  redirect(`${back}?baixa=1`);
}

export async function registerAgreementBoleto(formData: FormData) {
  const context = await requireOperatorAction();
  const id = z.uuid().safeParse(field(formData, "agreement_installment_id"));
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  if (!applicationId.success) redirect("/operador/solicitacoes");
  const back = `/operador/solicitacoes/${applicationId.data}`;
  const url = field(formData, "boleto_url");
  if (!id.success || !/^https:\/\/\S+$/.test(url)) redirect(`${back}?erro=boleto`);
  const { error } = await context.client.rpc("register_agreement_boleto", { p_id: id.data, p_boleto_url: url, p_digitable_line: field(formData, "digitable_line").slice(0, 120) || null });
  if (error) redirect(`${back}?erro=boleto`);
  revalidatePath(back);
  redirect(`${back}?boleto=1`);
}

export async function cancelAgreement(formData: FormData) {
  const context = await requireOperatorAction();
  if (!operatorCan(context.membership?.operator_role, "finance")) redirect("/acesso-negado");
  const id = z.uuid().safeParse(field(formData, "agreement_id"));
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  if (!applicationId.success) redirect("/operador/solicitacoes");
  const back = `/operador/solicitacoes/${applicationId.data}`;
  const reason = field(formData, "reason");
  if (!id.success || reason.length < 3 || reason.length > 300 || field(formData, "confirm") !== "yes") {
    redirect(`${back}?erro=acordo-cancelar`);
  }
  const chargesClosed = await closeAgreementCharges(context.client, id.data).catch(() => false);
  if (!chargesClosed) redirect(`${back}?erro=acordo-cancelamento-cobranca`);
  const { error } = await context.client.rpc("cancel_agreement", { p_agreement_id: id.data, p_reason: reason });
  if (error) redirect(`${back}?erro=acordo-cancelamento-cobranca`);
  revalidatePath(back);
  redirect(`${back}?acordo=cancelado`);
}
