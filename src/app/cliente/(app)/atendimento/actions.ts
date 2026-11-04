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
  // A payment proof request goes straight to the attachment of the new request (one flow, no searching).
  redirect(field("kind") === "comprovante" ? "/cliente/atendimento?enviado=1&anexar=1#pedidos" : "/cliente/atendimento?enviado=1");
}

/** Customer says a purchase is not theirs (possible fraud); the database checks the session and that the sale is theirs. */
export async function reportUnrecognizedPurchase(formData: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const saleId = String(formData.get("sale_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(saleId)) redirect("/cliente/compras");
  const message = String(formData.get("message") ?? "").trim().slice(0, 2000);
  const result = await customerRpc<string>("customer_create_request", { p_token: token, p_kind: "nao_reconheco", p_sale_id: saleId, p_message: message });
  if (result === "invalid_session") redirect("/cliente");
  if (result !== "ok") redirect(`/cliente/compras/${saleId}?naoreconheco=${result ?? "invalid"}#nao-reconheco`);
  revalidatePath("/cliente/atendimento");
  redirect(`/cliente/compras/${saleId}?naoreconheco=ok#nao-reconheco`);
}
