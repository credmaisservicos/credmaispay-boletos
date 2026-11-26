"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { requireOperatorPermission } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";

const back = "/operador/configuracoes/parcelamento";

function installmentValue(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !/^\d{1,2}$/.test(value.trim())) return null;
  const count = Number(value);
  return count >= 1 && count <= 48 ? count : null;
}

export async function saveInstallmentLimits(formData: FormData) {
  const { client } = await requireOperatorPermission("admin");
  if (formData.getAll("max_installments").length !== 1) redirect(`${back}?erro=valores`);
  const defaultLimit = installmentValue(formData.get("max_installments"));
  if (defaultLimit === null) redirect(`${back}?erro=valores`);

  const { data: settings, error: loadError } = await client.from("platform_settings")
    .select("max_installments_by_segment").eq("singleton", true).maybeSingle();
  const current: unknown = settings?.max_installments_by_segment;
  if (loadError || !current || typeof current !== "object" || Array.isArray(current)) redirect(`${back}?erro=carregar`);

  // Preserve overrides from segments not present in this version of the registration form.
  const overrides: Record<string, number> = Object.fromEntries(Object.entries(current).filter(([key]) => !Object.hasOwn(STORE_SEGMENTS, key)));
  for (const segment of Object.keys(STORE_SEGMENTS)) {
    const values = formData.getAll(`segment_${segment}`);
    if (values.length !== 1 || typeof values[0] !== "string") redirect(`${back}?erro=valores`);
    if (values[0].trim() === "") continue;
    const value = installmentValue(values[0]);
    if (value === null) redirect(`${back}?erro=valores`);
    overrides[segment] = value;
  }
  if (Object.values(overrides).some(value => !Number.isInteger(value) || value < 1 || value > 48)) redirect(`${back}?erro=carregar`);

  await requireFreshMfa(client, back);
  const { error } = await client.rpc("set_installment_limits", { p_default: defaultLimit, p_by_segment: overrides });
  if (error) redirect(`${back}?erro=salvar`);
  revalidatePath("/operador/configuracoes", "layout");
  revalidatePath("/loja", "layout");
  revalidatePath("/operador/solicitacoes", "layout");
  redirect(`${back}?salvo=1`);
}
