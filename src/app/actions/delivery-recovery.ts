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
  if (!parsed.success) redirect("/operador/entregas?erro=dados");
  const { error } = await client.rpc("resolve_operational_delivery", {
    p_id: parsed.data.id, p_updated_at: parsed.data.updatedAt, p_outcome: parsed.data.outcome, p_note: parsed.data.note,
  });
  if (error) redirect(`/operador/entregas?erro=${error.code === "40001" ? "alterada" : "salvar"}`);
  revalidatePath("/operador/entregas");
  revalidatePath("/operador/saude");
  redirect("/operador/entregas?atualizada=1");
}
