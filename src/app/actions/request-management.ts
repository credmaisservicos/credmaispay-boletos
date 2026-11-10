"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { listReturnQuery } from "@/lib/operator/list-return";
import { customerRpc, customerToken } from "@/lib/customer/session";

export async function manageCustomerRequest(data: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const id = z.uuid().safeParse(String(data.get("id") ?? ""));
  const action = z.enum(["comment", "cancel"]).safeParse(data.get("operation"));
  const message = String(data.get("message") ?? "").trim();
  const result = id.success && action.success && message.length <= 2000 ? await customerRpc<string>("customer_manage_request", { p_token: token, p_id: id.data, p_action: action.data, p_message: message || null }) : "invalid";
  if (result === "invalid_session") redirect("/cliente");
  revalidatePath("/cliente/atendimento");
  revalidatePath("/operador/atendimentos");
  redirect(`/cliente/atendimento?${result === "ok" ? "atualizado=1" : `erro=${encodeURIComponent(result ?? "unavailable")}`}#pedidos`);
}

export async function manageOperatorCustomerRequest(data: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const id = z.uuid().safeParse(String(data.get("id") ?? ""));
  const action = z.enum(["close", "reopen"]).safeParse(data.get("operation"));
  const reason = z.string().trim().min(3).max(300).safeParse(data.get("reason"));
  if (!id.success || !action.success || !reason.success) redirect("/operador/atendimentos?erro=1");
  const { error } = await context.client.rpc("manage_customer_request", { p_id: id.data, p_action: action.data, p_reason: reason.data });
  if (error) redirect("/operador/atendimentos?erro=salvar");
  revalidatePath("/operador/atendimentos");
  revalidatePath("/cliente/atendimento");
  const back = new URLSearchParams(listReturnQuery(data));
  // Keep the list the operator was on; "todos" only when no filter came back, so the changed item stays visible.
  if (!back.has("filtro")) back.set("filtro", "todos");
  redirect(`/operador/atendimentos?atualizado=1&${back}`);
}
