"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";
import { storeListPage } from "@/lib/store/list-filters";
import { notificationTypeFilter } from "@/lib/ui/notifications";
import { requestUnitSelection } from "@/lib/store/active-unit";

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

  const markWithNext = async () => {
    const { error } = await context.client.from("user_notifications").update({ read_at: new Date().toISOString() })
      .eq("user_id", context.user.id).is("read_at", null).is("archived_at", null);
    return Boolean(error);
  };
  let failed: boolean;
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  let token: string | undefined;
  try {
    token = (await context.client.auth?.getSession?.())?.data?.session?.access_token;
  } catch {
    token = undefined;
  }
  if (!backendURL || !token) {
    failed = await markWithNext();
  } else {
    try {
      const base = new URL(backendURL);
      if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
        failed = await markWithNext();
      } else {
        const { requested, explicit } = await requestUnitSelection();
        const headers: Record<string, string> = { authorization: `Bearer ${token}` };
        if (requested && (explicit || context.unit.multi)) headers["x-active-store"] = requested;
        const response = await fetch(new URL("/api/actions/notifications/read-all", base), {
          method: "POST", headers, cache: "no-store", signal: AbortSignal.timeout(5_000),
        });
        failed = response.status >= 500 ? await markWithNext() : !response.ok;
      }
    } catch {
      failed = await markWithNext();
    }
  }
  revalidatePath(`${area}/notificacoes`);
  search.set(failed ? "erro" : "atualizadas", "1");
  redirect(`${area}/notificacoes?${search}`);
}
