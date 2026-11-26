import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { customerRpc, customerToken } from "@/lib/customer/session";

/** Access to a selfie link does not grant access to a purchase or serve as identity evidence. */
export async function identityContractHref(client: SupabaseClient, applicationId: string) {
  const token = await customerToken();
  if (!token) return null;
  const { data: sale, error } = await client.from("sales").select("id, status").eq("application_id", applicationId).maybeSingle();
  if (error || !sale || sale.status !== "active") return null;
  const contract = await customerRpc<{ status: string }>("customer_contract", { p_token: token, p_sale_id: sale.id });
  return contract?.status === "pending" ? `/cliente/compras/${sale.id}#contrato` : null;
}
