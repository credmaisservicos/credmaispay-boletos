"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOperatorPermission } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { operatorMonthRange } from "@/lib/operator-modules";
import type { SupabaseClient } from "@supabase/supabase-js";

const field = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
};

const monthOf = (formData: FormData) => {
  const month = field(formData, "mes");
  return operatorMonthRange(month) ? month : null;
};

export async function closeMonthlyPeriod(formData: FormData) {
  const context = await requireOperatorPermission("finance");
  if (!operatorCan(context.membership.operator_role, "finance") || field(formData, "confirm") !== "sim") {
    redirect("/operador/fechamento?erro=confirmacao");
  }
  const month = monthOf(formData);
  if (!month) redirect("/operador/fechamento?erro=periodo");
  const { error } = await (context.client as unknown as SupabaseClient).rpc("close_monthly_closing", {
    p_month: `${month}-01`,
    p_confirmed: true,
  });
  if (error) redirect(`/operador/fechamento?mes=${month}&erro=fechamento`);
  redirect(`/operador/fechamento?mes=${month}&fechado=1`);
}

export async function reopenMonthlyPeriod(formData: FormData) {
  const context = await requireOperatorPermission("finance");
  if (!operatorCan(context.membership.operator_role, "finance")) redirect("/operador/fechamento?erro=permissao");
  const month = monthOf(formData);
  const reason = field(formData, "reason");
  if (!month || !z.string().min(3).max(300).safeParse(reason).success) redirect("/operador/fechamento?erro=reabertura");
  const { error } = await (context.client as unknown as SupabaseClient).rpc("reopen_monthly_closing", {
    p_month: `${month}-01`,
    p_reason: reason,
  });
  if (error) redirect(`/operador/fechamento?mes=${month}&erro=reabertura`);
  redirect(`/operador/fechamento?mes=${month}&reaberto=1`);
}
