"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { operatorCan } from "@/lib/operator/permissions";
import { REVERTIBLE_SETTINGS } from "@/lib/operator/settings-history";
import { PLATFORM_NOTICE_TAG } from "@/lib/notice";
import { SETTINGS_SECTIONS, settingsHref } from "@/app/operador/configuracoes/sections";

const input = z.object({ event: z.string().uuid(), keys: z.array(z.string()).min(1).max(20) });

/** Puts the settings of one recorded change back to their previous values (administrators only; the database checks again). */
export async function revertSettingsChange(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "admin")) redirect("/acesso-negado");
  // Only our own settings pages are valid places to come back to.
  const from = String(formData.get("from") ?? "");
  const back = SETTINGS_SECTIONS.map((section) => settingsHref(section.slug)).find((href) => href === from) ?? "/operador/configuracoes/historico";
  const parsed = input.safeParse({ event: formData.get("event"), keys: formData.getAll("keys").map(String) });
  if (!parsed.success || parsed.data.keys.some((key) => !REVERTIBLE_SETTINGS.has(key))) redirect(`${back}?erro=desfazer`);
  await requireFreshMfa(context.client, back);
  const { data, error } = await context.client.rpc("revert_platform_settings", { p_event: parsed.data.event, p_keys: parsed.data.keys });
  if (error) redirect(`${back}?erro=desfazer`);
  if (data === "awaiting_second") redirect("/operador/financeiro/aprovacoes?resultado=solicitada");
  if (data === "protected_terms" || data === "scheduled_exists") redirect(`/operador/configuracoes/tarifas?erro=${data}`);
  if (data === "approved" && parsed.data.keys.some((key) => key === "notice_text" || key === "notice_until")) updateTag(PLATFORM_NOTICE_TAG);
  revalidatePath("/operador/configuracoes", "layout");
  redirect(`${back}?desfeito=1`);
}

export async function approveFinancialSetting(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "admin")) redirect("/acesso-negado");
  const back = "/operador/financeiro/aprovacoes";
  const id = z.uuid().safeParse(formData.get("approval_id"));
  if (!id.success) redirect(`${back}?erro=changed`);
  await requireFreshMfa(context.client, back);
  const { data, error } = await context.client.rpc("approve_financial_settings", { p_id: id.data });
  if (error) redirect(`${back}?erro=unavailable`);
  if (data === "protected_terms" || data === "scheduled_exists") redirect(`/operador/configuracoes/tarifas?erro=${data}`);
  if (data === "scheduled") {
    revalidatePath(back);
    revalidatePath("/operador/configuracoes/tarifas");
    redirect("/operador/configuracoes/tarifas?agendada=1");
  }
  if (data !== "approved") redirect(`${back}?erro=${data === "own_request" ? "own_request" : "changed"}`);
  // A mixed history reversal can carry banner fields alongside financial settings.
  updateTag(PLATFORM_NOTICE_TAG);
  revalidatePath("/operador/configuracoes", "layout");
  revalidatePath("/operador/lojas/[id]", "page");
  revalidatePath("/operador/fila");
  revalidatePath("/operador/vencidas");
  revalidatePath(back);
  redirect(`${back}?resultado=aplicada`);
}
