"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { isPreviewMode } from "@/lib/preview/client";
import { parseMoneyCents } from "@/lib/ui/money";

/** Applies the chosen unit settings to the selected units; "manter" keeps each setting as it is. */
export async function applyNetworkDefaults(form: FormData) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  if (await isPreviewMode()) redirect("/unidades/padroes?erro=previa");
  const units = z.array(z.uuid()).min(1).max(200).safeParse(form.getAll("unidade"));
  const visibility = z.enum(["manter", "proprias", "todas"]).safeParse(form.get("visibilidade"));
  const alertRaw = String(form.get("alerta") ?? "").trim();
  const alert = alertRaw ? parseMoneyCents(alertRaw) : null;
  if (!units.success || !visibility.success || (alertRaw && (alert === null || !Number.isFinite(alert) || alert < 0 || alert > 1_000_000))
    || (visibility.data === "manter" && !alertRaw)) redirect("/unidades/padroes?erro=dados");
  const { error } = await client.rpc("apply_network_store_defaults", {
    p_store_ids: [...new Set(units.data)],
    p_staff_sees_own_only: visibility.data === "manter" ? null : visibility.data === "proprias",
    p_low_balance_cents: alertRaw ? alert : null,
  });
  revalidatePath("/unidades/padroes");
  redirect(error ? `/unidades/padroes?erro=${error.code === "42501" ? "acesso" : "aplicar"}` : "/unidades/padroes?aplicado=1");
}

/** Sets (or clears, when empty) the goal of one unit for a month. */
export async function setNetworkGoal(form: FormData) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  const month = String(form.get("mes") ?? "");
  const back = (query: string) => `/unidades/metas?mes=${/^\d{4}-\d{2}$/.test(month) ? month : ""}&${query}`;
  if (await isPreviewMode()) redirect(back("erro=previa"));
  const store = z.uuid().safeParse(form.get("unidade"));
  const raw = String(form.get("meta") ?? "").trim();
  const target = raw ? parseMoneyCents(raw) : null;
  if (!store.success || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || (raw && (target === null || !Number.isFinite(target) || target < 1))) redirect(back("erro=dados"));
  const { error } = await client.rpc("set_network_goal", { p_store: store.data, p_month: `${month}-01`, p_target_cents: target });
  revalidatePath("/unidades/metas");
  redirect(back(error ? `erro=${error.code === "42501" ? "acesso" : "salvar"}` : "salvo=1"));
}
