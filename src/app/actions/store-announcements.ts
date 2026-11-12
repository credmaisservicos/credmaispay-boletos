"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";

/** Marks every announcement still unread by this user as read (same RPC as the single "Marcar como lido"). */
export async function markAllAnnouncementsRead() {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !context.membership.store_id) redirect("/entrar");
  // Row-level security limits both reads to this store's announcements and this user's reads.
  const [{ data: items }, { data: reads }] = await Promise.all([
    context.client.from("store_announcements").select("id").order("created_at", { ascending: false }).limit(50),
    context.client.from("store_announcement_reads").select("announcement_id").eq("user_id", context.user.id),
  ]);
  const read = new Set((reads ?? []).map((row) => row.announcement_id));
  for (const item of items ?? []) if (!read.has(item.id)) await context.client.rpc("mark_announcement_read", { p_id: item.id });
  revalidatePath("/loja/comunicados");
  revalidatePath("/loja");
  redirect("/loja/comunicados");
}
