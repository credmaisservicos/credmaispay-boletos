import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { selectByIds } from "@/lib/queries/batch";
import { todayInBrazil } from "@/lib/ui/labels";

/**
 * Notice when the customer has an overdue installment in another active purchase of this store.
 * Read with the user's session (row-level security keeps it to the store and, for staff limited to their
 * own sales, to those sales). Information only: it never blocks or refuses the request.
 */
export async function OtherLateNotice({ client, customerId, exceptSaleId }: { client: SupabaseClient; customerId: string; exceptSaleId?: string }) {
  const { data: applications } = await client.from("applications").select("id").eq("customer_id", customerId).eq("status", "sale_completed").limit(200);
  const { data: sales } = await selectByIds<{ id: string; status: string }>(client, "sales", "id, status", (applications ?? []).map((row) => row.id), "application_id");
  const saleIds = sales.filter((sale) => sale.status === "active" && sale.id !== exceptSaleId).map((sale) => sale.id);
  if (!saleIds.length) return null;
  const { count } = await client.from("installments").select("id", { count: "exact", head: true })
    .in("sale_id", saleIds.slice(0, 200)).not("status", "in", "(paid,cancelled)").is("agreement_id", null).lt("due_on", todayInBrazil());
  if (!count) return null;
  return <div className="form-error mb-3" role="status">Este cliente tem {count} parcela(s) em atraso em outra compra nesta loja. A CredMaisPay já está cobrando; se ele estiver aqui, oriente o pagamento. A análise decide normalmente. <Link className="font-bold underline action-control" href={`/loja/clientes/${customerId}`}>Ver cliente</Link></div>;
}
