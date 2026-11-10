"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";
import { storeListPage } from "@/lib/store/list-filters";
import { notificationTypeFilter } from "@/lib/ui/notifications";

/** Marks every notification of the signed-in user as read (RLS limits the update to own rows). */
export async function markAllNotificationsRead(data: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["operator", "store_admin", "store_staff"].includes(context.membership.role)) redirect("/acesso-negado");
  const area = context.membership.role === "operator" ? "/operador" : "/loja";
  const filter = data.get("filtro");
  const search = new URLSearchParams(filter === "nao-lidas" || filter === "arquivadas" ? { filtro: filter } : {});
  const type = notificationTypeFilter(data.get("tipo"));
  if (type) search.set("tipo", type.key);
  const page = storeListPage(String(data.get("pagina") ?? ""));
  if (page > 1) search.set("pagina", String(page));
  const { error } = await context.client.from("user_notifications").update({ read_at: new Date().toISOString() }).eq("user_id", context.user.id).is("read_at", null).is("archived_at", null);
  revalidatePath(`${area}/notificacoes`);
  search.set(error ? "erro" : "atualizadas", "1");
  redirect(`${area}/notificacoes?${search}`);
}
