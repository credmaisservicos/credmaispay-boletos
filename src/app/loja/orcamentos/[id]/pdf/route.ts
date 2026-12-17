import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { textPdf } from "@/lib/pdf";
import { storeCan } from "@/lib/store/permissions";
import { quotationShareable, quotationShareLines } from "@/lib/store/quotation-sharing";
import { todayInBrazil } from "@/lib/ui/labels";

const headers = { "Cache-Control": "private, no-store" };
const unavailable = () => new Response("Orçamento indisponível para compartilhar.", { status: 404, headers });
const failed = () => new Response("Não foi possível consultar o orçamento agora. Tente novamente.", { status: 503, headers });
const denied = () => new Response("Acesso negado.", { status: 403, headers });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await getAccessContext();
  const member = context?.membership;
  if (!context || context.unit.needsChoice || !member?.active || !member.store_id || !["store_admin", "store_staff"].includes(member.role) || !storeCan(member, "agenda_ler")) return denied();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return unavailable();

  const { client } = context;
  const storeId = member.store_id;
  const [store, billing] = await Promise.all([
    client.from("stores").select("name,active").eq("id", storeId).maybeSingle(),
    client.rpc("store_billing_block", { p_store_id: storeId }),
  ]);
  if (store.error || billing.error || typeof billing.data !== "boolean") return failed();
  if (!store.data?.active || billing.data) return denied();

  const { data: quote, error } = await client.from("store_quotations")
    .select("description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,stage,interest_id")
    .eq("store_id", storeId).eq("id", id.data).maybeSingle();
  if (error) return error.code === "42501" ? denied() : failed();
  if (!quote || !quotationShareable(quote, todayInBrazil())) return unavailable();
  if (quote.interest_id) {
    const { data, error: interestError } = await client.rpc("store_interests_page", { p_id: quote.interest_id });
    if (interestError) return interestError.code === "42501" ? denied() : failed();
    const interest = (data as { items?: { id: string; stage: string }[] } | null)?.items?.find(item => item.id === quote.interest_id);
    if (!interest || interest.stage === "cancelled") return unavailable();
  }

  const pdf = textPdf({ title: "Orçamento de compra", body: quotationShareLines(store.data.name, quote).join("\n\n"), footer: "CredCompras" });
  return new Response(Buffer.from(pdf), { headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="orcamento.pdf"' } });
}
