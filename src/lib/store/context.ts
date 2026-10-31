import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/access";

/**
 * Store-area access context, deduplicated per request so the layout and the page
 * share one auth check and one store lookup. Pages must still call this (not rely
 * on the layout) so every route validates the role on its own. A store blocked for an overdue setup
 * fee is redirected to the fee page unless the caller passes allowWhenBlocked.
 */
export const requireStore = cache(async (allowWhenBlocked = false) => {
  const context = await requireRole(["store_admin", "store_staff"]);
  const storeId = context.membership.store_id!;
  const [{ data: store }, { data: blocked }] = await Promise.all([
    context.client.from("stores").select("id, name").eq("id", storeId).maybeSingle(),
    context.client.rpc("store_billing_block", { p_store_id: storeId }),
  ]);
  // Setup fee overdue beyond the grace period: only the fee page and the account stay available.
  // The database also refuses new customers, proposals and sales for a blocked store.
  // Pages call requireStore() and are blocked; only the layout, the fee page and the account page
  // pass allowWhenBlocked.
  if (blocked === true && !allowWhenBlocked) redirect("/loja/mensalidade?bloqueado=1");
  return { ...context, storeId, storeName: store?.name ?? "Loja", blocked: blocked === true };
});
