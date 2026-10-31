import "server-only";
import { cache } from "react";
import { requireRole } from "@/lib/auth/access";

/**
 * Store-area access context, deduplicated per request so the layout and the page
 * share one auth check and one store lookup. Pages must still call this (not rely
 * on the layout) so every route validates the role on its own.
 */
export const requireStore = cache(async () => {
  const context = await requireRole(["store_admin", "store_staff"]);
  const storeId = context.membership.store_id!;
  const { data: store } = await context.client.from("stores").select("id, name").eq("id", storeId).maybeSingle();
  return { ...context, storeId, storeName: store?.name ?? "Loja" };
});
