"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { DUPLICATE_REVIEW_CAPABILITIES, DUPLICATE_REVIEW_REASONS } from "@/lib/store/customer-duplicate-review";

export async function requestCustomerDuplicateReview(formData: FormData) {
  const { client } = await requireStoreCan([...DUPLICATE_REVIEW_CAPABILITIES]);
  if (await isPreviewMode()) redirect("/loja/clientes");
  const customer = z.uuid().safeParse(formData.get("customer"));
  if (!customer.success) redirect("/loja/clientes");
  const path = `/loja/clientes/${customer.data}/duplicados`;
  const other = z.uuid().safeParse(formData.get("other"));
  const reason = z.enum(Object.keys(DUPLICATE_REVIEW_REASONS)).safeParse(formData.get("reason"));
  if (!other.success || other.data === customer.data || !reason.success) redirect(`${path}?erro=selecao`);
  const { data, error } = await client.rpc("request_customer_duplicate_review", {
    p_customer_id: customer.data, p_other_id: other.data, p_reason: reason.data,
  });
  const ticket = z.object({ ticket_id: z.uuid(), opened: z.boolean() }).safeParse(data);
  if (error || !ticket.success) {
    const code = error?.code === "42501" ? "acesso" : error?.code === "54000" ? "limite" : "pedido";
    redirect(`${path}?erro=${code}`);
  }
  revalidatePath("/loja/suporte");
  revalidatePath("/operador/suporte");
  redirect(`/loja/suporte/${ticket.data.ticket_id}${ticket.data.opened ? "?aberto=1" : ""}`);
}
