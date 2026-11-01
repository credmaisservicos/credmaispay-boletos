"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { customerRpc, customerToken } from "@/lib/customer/session";

/** Customer opens a service request (session checked by the database). */
export async function createCustomerRequest(formData: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const field = (key: string) => { const item = formData.get(key); return typeof item === "string" ? item.trim() : ""; };
  const saleId = /^[0-9a-f-]{36}$/i.test(field("sale_id")) ? field("sale_id") : null;
  const result = await customerRpc<string>("customer_create_request", { p_token: token, p_kind: field("kind"), p_sale_id: saleId, p_message: field("message").slice(0, 2000) });
  if (result !== "ok") redirect(`/cliente/atendimento?erro=${result ?? "invalid"}`);
  revalidatePath("/cliente/atendimento");
  redirect("/cliente/atendimento?enviado=1");
}
