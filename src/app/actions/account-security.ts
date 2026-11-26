"use server";

import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { isPreviewMode } from "@/lib/preview/client";

async function account() {
  if (await isPreviewMode()) return null;
  const context = await getAccessContext();
  if (!context || !("client" in context) || !context.membership?.active) return null;
  const role = context.membership.role;
  if (!["operator", "store_admin", "store_staff"].includes(role)) return null;
  return { ...context, role, path: role === "operator" ? "/operador/conta" : "/loja/conta" };
}

export async function changeAccountPassword(value: string, nonce?: string) {
  const password = z.string().min(12).max(1024).safeParse(value);
  if (!password.success) return { ok: false, message: "Use uma senha com pelo menos 12 caracteres." };
  if (nonce !== undefined && !/^\d{6}$/.test(nonce)) return { ok: false, needsCode: true, message: "Informe os seis números do código." };
  const context = await account();
  if (!context) return { ok: false, message: "Entre novamente para alterar sua senha." };
  if (context.mfaEnabled) await requireFreshMfa(context.client, context.path);
  const { error } = await context.client.auth.updateUser({ password: password.data, ...(nonce ? { nonce } : {}) });
  if (error?.code === "reauthentication_needed") {
    const sent = await context.client.auth.reauthenticate();
    return sent.error ? { ok: false, message: "Não foi possível enviar o código. Aguarde e tente novamente." }
      : { ok: false, needsCode: true, message: "Código enviado aos seus dados de acesso. Informe os seis números para salvar a senha." };
  }
  if (error?.code === "reauthentication_not_valid") {
    return { ok: false, needsCode: true, message: "Código incorreto ou vencido. Confira a mensagem ou solicite outro." };
  }
  return error ? { ok: false, message: "Não foi possível salvar a senha. Tente novamente ou solicite a recuperação de acesso." } : { ok: true };
}

export async function removeAccountFactor(value: string) {
  const factor = z.uuid().safeParse(value);
  const context = await account();
  if (!factor.success || !context) return { ok: false, message: "Entre novamente para alterar sua verificação." };
  const verified = (context.user.factors ?? []).filter(item => item.status === "verified");
  if (!verified.some(item => item.id === factor.data)) return { ok: false, message: "O método de verificação mudou. Atualize a página." };
  if (verified.length === 1) {
    if (context.role === "operator") return { ok: false, message: "Ative outro método de verificação antes de remover este." };
    const { data: required, error } = await context.client.rpc("store_owner_mfa_required");
    if (error || typeof required !== "boolean") return { ok: false, message: "Não foi possível conferir a regra da conta. Atualize a página." };
    if (required) return { ok: false, message: "Ative outro método de verificação antes de remover este." };
  }
  await requireFreshMfa(context.client, context.path);
  const { error } = await context.client.auth.mfa.unenroll({ factorId: factor.data });
  return error ? { ok: false, message: "Não foi possível remover este método. Confira seu acesso e tente novamente." } : { ok: true };
}
