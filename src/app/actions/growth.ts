"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };

async function operatorContext() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  return context;
}

/** The CredMaisPay team answers a customer's purchase rating. */
export async function replyCustomerRating(formData: FormData) {
  const context = await operatorContext();
  const id = z.uuid().safeParse(field(formData, "id"));
  const reply = field(formData, "reply");
  if (!id.success || reply.length < 2 || reply.length > 1000) redirect("/operador/avaliacoes?erro=resposta");
  const { error } = await context.client.rpc("reply_customer_rating", { p_id: id.data, p_reply: reply });
  if (error) redirect("/operador/avaliacoes?erro=resposta");
  revalidatePath("/operador/avaliacoes");
  redirect("/operador/avaliacoes?respondida=1");
}

const goalNumber = z.coerce.number().int().min(0).max(100000);

/** Admin sets the monthly goal of a field seller (visits, opportunities and conversions). */
export async function setFieldGoal(formData: FormData) {
  const context = await operatorContext();
  if (!operatorCan(context.membership!.operator_role ?? "admin", "admin")) redirect("/operador/rua?erro=meta");
  const team = z.uuid().safeParse(field(formData, "team_id"));
  const seller = z.uuid().safeParse(field(formData, "seller_id"));
  const month = /^\d{4}-\d{2}$/.test(field(formData, "month")) ? `${field(formData, "month")}-01` : "";
  const visits = goalNumber.safeParse(field(formData, "visits"));
  const opportunities = goalNumber.safeParse(field(formData, "opportunities"));
  const conversions = goalNumber.safeParse(field(formData, "conversions"));
  if (!team.success || !seller.success || !month || !visits.success || !opportunities.success || !conversions.success) redirect("/operador/rua?erro=meta");
  const { error } = await context.client.rpc("operator_set_field_goal", {
    p_team: team.data, p_seller: seller.data, p_month: month, p_visits: visits.data, p_opportunities: opportunities.data, p_conversions: conversions.data,
  });
  if (error) redirect("/operador/rua?erro=meta");
  revalidatePath("/operador/rua");
  redirect("/operador/rua?meta=1");
}
