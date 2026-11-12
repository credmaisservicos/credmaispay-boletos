import { z } from "zod";
import type { getAccessContext } from "@/lib/auth/access";

type Client = NonNullable<Awaited<ReturnType<typeof getAccessContext>>>["client"];
export type TaskLinkValues = { store_id?: string | null; customer_id?: string | null; customer_request_id: string | null; aftersale_event_id: string | null };

const text = (form: FormData, name: string) => { const value = form.get(name); return typeof value === "string" ? value.trim() : ""; };

/**
 * Optional links of a reminder: protocol (same rule as the queue), store and customer by CPF.
 * The customer is resolved with the operator's own client; a CPF without a customer is "cpf".
 * An empty CPF leaves the current customer link untouched.
 */
export async function taskLinks(client: Client, form: FormData): Promise<{ error: "cpf" | "campos" } | { values: TaskLinkValues }> {
  const type = text(form, "protocol_type"), code = text(form, "protocol_id"), store = text(form, "store_id"), cpf = text(form, "customer_cpf").replace(/\D/g, "");
  if ((!type && code) || (type && (!["atendimento", "pos-venda"].includes(type) || !z.uuid().safeParse(code).success))) return { error: "campos" };
  if (store && !z.uuid().safeParse(store).success) return { error: "campos" };
  const values: TaskLinkValues = { store_id: store || null, customer_request_id: type === "atendimento" ? code : null, aftersale_event_id: type === "pos-venda" ? code : null };
  if (text(form, "customer_cpf")) {
    if (cpf.length !== 11) return { error: "cpf" };
    const { data, error } = await client.from("customers").select("id").eq("cpf", cpf).order("created_at", { ascending: false }).limit(1);
    if (error || !data?.length) return { error: "cpf" };
    values.customer_id = data[0].id;
  }
  return { values };
}
