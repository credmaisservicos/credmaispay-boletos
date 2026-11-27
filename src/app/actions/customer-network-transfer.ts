"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";

const base = z.object({ customer: z.uuid(), action: z.enum(["request", "complete", "cancel"]) });

export async function changeStoreCustomerTransfer(formData: FormData) {
  const { client } = await requireStoreCan(["clientes_ler", "clientes_editar"]);
  if (await isPreviewMode()) redirect("/loja/clientes");
  const input = base.safeParse({ customer: formData.get("customer"), action: formData.get("action") });
  if (!input.success) redirect("/loja/clientes");
  const { customer, action } = input.data;
  const related = z.uuid().safeParse(formData.get(action === "request" ? "destination" : "transfer"));
  const path = `/loja/clientes/${customer}`;
  if (!related.success) redirect(`${path}?transferencia=invalid#transferencia`);
  const result = action === "request" ? await client.rpc("request_store_customer_transfer", {
    p_customer_id: customer, p_destination_store_id: related.data,
  }) : await client.rpc("finish_store_customer_transfer", { p_customer_id: customer, p_transfer_id: related.data, p_action: action });
  const response = z.enum(["requested", "pending", "completed", "cancelled", "requires_consent", "duplicate", "unavailable"]).safeParse(result.data);
  const code = result.error?.code === "42501" ? "denied" : result.error || !response.success ? "error" : response.data;
  revalidatePath(path);
  if (code === "completed") revalidatePath("/loja/clientes");
  redirect(`${path}?transferencia=${code}#transferencia`);
}
