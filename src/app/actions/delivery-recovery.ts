"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOperatorPermission } from "@/lib/operator/context";

const schema = z.object({
  id: z.string().uuid(), updatedAt: z.string().datetime({ offset: true }),
  outcome: z.enum(["retry", "sent", "not_sent", "cancel"]), note: z.string().trim().min(10).max(1000),
  confirmed: z.literal("yes"),
});

export async function recoverOperationalDelivery(formData: FormData) {
  const { client } = await requireOperatorPermission("admin");
  const parsed = schema.safeParse({ id: formData.get("id"), updatedAt: formData.get("updated_at"),
    outcome: formData.get("outcome"), note: formData.get("note"), confirmed: formData.get("confirmed") });
  const back = new URLSearchParams();
  const filter = formData.get("filtro"), page = formData.get("pagina");
  if (typeof filter === "string" && ["incertas", "falhas", "historico"].includes(filter)) back.set("filtro", filter);
  if (typeof page === "string" && /^[1-9][0-9]{0,4}$/.test(page) && Number(page) > 1 && Number(page) <= 10000) back.set("pagina", page);
  const returnTo = (key: "erro" | "atualizada", value: string) => {
    back.set(key, value);
    return "/operador/entregas?" + back.toString();
  };
  if (!parsed.success) redirect(returnTo("erro", "dados"));
  const { error } = await client.rpc("resolve_operational_delivery", {
    p_id: parsed.data.id, p_updated_at: parsed.data.updatedAt, p_outcome: parsed.data.outcome, p_note: parsed.data.note,
  });
  if (error) redirect(returnTo("erro", error.code === "40001" ? "alterada" : "salvar"));
  revalidatePath("/operador/entregas");
  revalidatePath("/operador/saude");
  redirect(returnTo("atualizada", "1"));
}
