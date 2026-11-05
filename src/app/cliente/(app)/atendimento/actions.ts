"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { customerRpc, customerToken } from "@/lib/customer/session";

// New requests (with the optional payment proof file) are created by /api/cliente/pedido.

/** Customer says a purchase is not theirs (possible fraud); the database checks the session and that the sale is theirs. */
export async function reportUnrecognizedPurchase(formData: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const saleId = String(formData.get("sale_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(saleId)) redirect("/cliente/compras");
  const message = String(formData.get("message") ?? "").trim().slice(0, 2000);
  const result = await customerRpc<string>("customer_create_request", { p_token: token, p_kind: "nao_reconheco", p_sale_id: saleId, p_message: message });
  if (result === "invalid_session") redirect("/cliente");
  if (!result || !/^[0-9a-f-]{36}$/i.test(result)) redirect(`/cliente/compras/${saleId}?naoreconheco=${result ?? "invalid"}#nao-reconheco`);
  revalidatePath("/cliente/atendimento");
  redirect(`/cliente/compras/${saleId}?naoreconheco=ok#nao-reconheco`);
}
