"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { operatorCan } from "@/lib/operator/permissions";
import { REVERTIBLE_SETTINGS } from "@/lib/operator/settings-history";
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
  const { error } = await context.client.rpc("revert_platform_settings", { p_event: parsed.data.event, p_keys: parsed.data.keys });
  if (error) redirect(`${back}?erro=desfazer`);
  revalidatePath("/operador/configuracoes", "layout");
  redirect(`${back}?desfeito=1`);
}
