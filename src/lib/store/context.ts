import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/access";
import { storeCan, type StoreCapability } from "@/lib/store/permissions";

/**
 * Store-area access context, deduplicated per request so the layout and the page
 * share one auth check and one store lookup. Pages must still call this (not rely
 * on the layout) so every route validates the role on its own. A store blocked for an overdue setup
 * fee is redirected to the fee page unless the caller passes allowWhenBlocked.
 */
// One auth check and store lookup per request, whatever allowWhenBlocked the layout and the page pass
// (cache() keys on arguments, so the flag stays outside).
const loadStore = cache(async () => {
  const context = await requireRole(["store_admin", "store_staff"]);
  // Several units and none picked (new session, or the picked one is no longer usable): the user chooses first.
  // A single-unit account never sees this screen.
  if (context.unit.needsChoice || !context.membership.store_id) redirect("/unidades");
  const storeId = context.membership.store_id!;
  const [{ data: store }, { data: blocked, error: billingError }] = await Promise.all([
    context.client.from("stores").select("id, name, segment").eq("id", storeId).maybeSingle(),
    context.client.rpc("store_billing_block", { p_store_id: storeId }),
  ]);
  // Setup fee overdue beyond the grace period: only the fee page and the account stay available.
  // The database also refuses new customers, proposals and sales for a blocked store.
  // Pages call requireStore() and are blocked; only the layout, the fee page and the account page
  // pass allowWhenBlocked.
  return { ...context, storeId, storeName: store?.name ?? "Loja", storeSegment: store?.segment ?? null, blocked: blocked === true, billingCheckError: Boolean(billingError) || typeof blocked !== "boolean" };
});

export async function requireStore(allowWhenBlocked = false) {
  const context = await loadStore();
  if (context.billingCheckError && !allowWhenBlocked) redirect("/loja/mensalidade?erro=verificacao");
  if (context.blocked && !allowWhenBlocked) redirect("/loja/mensalidade?bloqueado=1");
  return context;
}

/** The menu and directory share the same check for the active unit. */
export const loadStoreNetworkAdmin = cache(async () => {
  const { client, storeId, membership } = await loadStore();
  if (membership.role !== "store_admin") return false;
  const { data } = await client.rpc("my_store_network");
  return Array.isArray(data) && (data as { store_id: string; active: boolean }[]).some((unit) => unit.store_id === storeId && unit.active);
});

/** Store context for pages limited by the staff profile (the database applies the same rule to sales and payouts). Several capabilities: all are required. */
export async function requireStoreCan(capability: StoreCapability | StoreCapability[], allowWhenBlocked = false) {
  const context = await requireStore(allowWhenBlocked);
  if (![capability].flat().every((item) => storeCan(context.membership, item))) redirect("/loja?permissao=1");
  return context;
}

export async function requireStoreAny(capabilities: StoreCapability[]) {
  const context = await requireStore();
  if (!capabilities.some((capability) => storeCan(context.membership, capability))) redirect("/loja?permissao=1");
  return context;
}

/** First name for the greeting: the account name, else the name the store admin gave the member (empty when neither exists). */
export const loadStoreFirstName = cache(async () => {
  const { client, user } = await loadStore();
  const first = (name: unknown) => String(name ?? "").trim().split(/\s+/)[0];
  const fromAccount = first(user.user_metadata?.full_name);
  if (fromAccount) return fromAccount;
  try {
    const { data } = await client.from("user_memberships").select("display_name").eq("user_id", user.id).maybeSingle();
    return first(data?.display_name);
  } catch {
    return "";
  }
});
