"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";

/** Marks every notification of the signed-in user as read (RLS limits the update to own rows). */
export async function markAllNotificationsRead() {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["operator", "store_admin", "store_staff"].includes(context.membership.role)) redirect("/acesso-negado");
  const area = context.membership.role === "operator" ? "/operador" : "/loja";
  const { error } = await context.client.from("user_notifications").update({ read_at: new Date().toISOString() }).eq("user_id", context.user.id).is("read_at", null).is("archived_at", null);
  revalidatePath(`${area}/notificacoes`);
  redirect(`${area}/notificacoes?${error ? "erro=1" : "atualizadas=1"}`);
}
