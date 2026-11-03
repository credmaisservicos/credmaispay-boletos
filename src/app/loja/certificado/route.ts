import { getAccessContext } from "@/lib/auth/access";
import { textPdf } from "@/lib/pdf";

/** Partner store certificate (PDF) for the counter or the store's social media. */
export async function GET() {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !context.membership.store_id) return new Response("Acesso negado.", { status: 403 });
  const { data: store } = await context.client.from("stores").select("name, legal_name, cnpj, city, state, created_at").eq("id", context.membership.store_id).maybeSingle();
  if (!store) return new Response("Loja não encontrada.", { status: 404 });
  const since = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date(store.created_at));
  const pdf = textPdf({
    title: "Certificado de loja parceira",
    body: `A CredMaisPay certifica que\n\n${store.name.toUpperCase()}\n${store.legal_name ?? ""}${store.cnpj ? ` · CNPJ ${store.cnpj.replace(/^([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})$/, "$1.$2.$3/$4-$5")}` : ""}\n${store.city ? `${store.city}${store.state ? `/${store.state}` : ""}` : ""}\n\né loja parceira credenciada do crediário CredMaisPay desde ${since}.\n\nNesta loja você pode comprar no carnê: faça sua ficha, aguarde a análise de crédito da CredMaisPay e pague as parcelas por boleto, com acompanhamento pelo app do cliente.\n\nPague somente pelos boletos emitidos pela CredMaisPay.`,
    footer: "CredMaisPay · crediário",
  });
  return new Response(Buffer.from(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=\"certificado-loja-parceira.pdf\"", "Cache-Control": "no-store" } });
}
