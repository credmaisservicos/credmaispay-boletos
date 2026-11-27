"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { deliverStorePixChangeNotices, verifyStorePixChange } from "@/lib/bank/store-pix-change";
import { operatorCan } from "@/lib/operator/permissions";
import { validatePayoutPix } from "@/lib/store/registration";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const storePath = "/loja/repasses/conta";
const financePath = "/operador/financeiro/contas-pix";
const field = (form: FormData, key: string) => { const value = form.get(key); return typeof value === "string" ? value : ""; };

async function storeContext() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "store_admin" || !context.membership.store_id) redirect("/acesso-negado");
  await requireFreshMfa(context.client, storePath);
  return context;
}

export async function requestStorePixChange(form: FormData) {
  const context = await storeContext();
  const { data: key } = validatePayoutPix({ payout_pix_key: field(form, "pix_key"), payout_pix_key_type: field(form, "pix_key_type") });
  if (!key || field(form, "confirm") !== "yes") redirect(`${storePath}?resultado=invalid_key`);
  const { data, error } = await context.client.rpc("request_store_pix_change", { p_key_type: key.payout_pix_key_type, p_key: key.payout_pix_key });
  revalidatePath(storePath);
  redirect(`${storePath}?resultado=${error || typeof data !== "string" ? "unavailable" : encodeURIComponent(data)}`);
}

export async function contestStorePixChange(form: FormData) {
  const context = await storeContext();
  const id = z.uuid().safeParse(field(form, "id"));
  if (!id.success || field(form, "confirm") !== "yes") redirect(`${storePath}?resultado=unavailable`);
  const { data, error } = await context.client.rpc("contest_store_pix_change", { p_id: id.data });
  revalidatePath(storePath);
  redirect(`${storePath}?resultado=${!error && data === true ? "contested" : "unavailable"}`);
}

export async function reviewStorePixChange(form: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) redirect("/acesso-negado");
  const selected = z.object({ id: z.uuid(), mode: z.enum(["review", "notices", "activate"]), confirm: z.literal("yes") })
    .safeParse({ id: field(form, "id"), mode: field(form, "mode"), confirm: field(form, "confirm") });
  if (!selected.success) redirect(`${financePath}?resultado=unavailable`);
  await requireFreshMfa(context.client, financePath);
  const { id, mode } = selected.data;
  const { data: raw, error } = await context.client.rpc("store_pix_change_review", { p_id: id });
  const current = z.object({ status: z.string(), external: z.boolean() }).safeParse(raw);
  if (error || !current.success) redirect(`${financePath}?resultado=changed`);
  if (mode === "activate" && current.data.status !== "ready") redirect(`${financePath}?resultado=${encodeURIComponent(current.data.status)}`);
  if (mode === "review" && !["ownership_pending", "awaiting_review", "awaiting_second"].includes(current.data.status)) redirect(`${financePath}?resultado=changed`);
  if (mode === "notices" && current.data.status !== "notices_pending") redirect(`${financePath}?resultado=changed`);
  const admin = createSupabaseAdminClient();
  if (mode !== "notices" && current.data.external && (!admin || !await verifyStorePixChange(admin, id))) {
    redirect(`${financePath}?resultado=ownership_pending`);
  }
  let outcome: unknown = "notices_pending";
  if (mode === "activate") {
    const { data, error } = await context.client.rpc("activate_store_pix_change", { p_id: id });
    outcome = error ? "unavailable" : data;
  } else if (mode === "review") {
    const { data, error } = await context.client.rpc("approve_store_pix_change", { p_id: id });
    outcome = error ? "unavailable" : data;
  }
  if (outcome === "notices_pending" && admin) await deliverStorePixChangeNotices(admin, id);
  revalidatePath(financePath);
  revalidatePath(storePath);
  revalidatePath("/loja/repasses");
  redirect(`${financePath}?resultado=${typeof outcome === "string" ? encodeURIComponent(outcome) : "unavailable"}`);
}
