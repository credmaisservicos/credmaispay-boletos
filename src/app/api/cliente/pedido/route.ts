import { customerRpc, customerToken, type CustomerOverview } from "@/lib/customer/session";
import { attachCustomerFile } from "@/lib/customer/attachment";

const back = (query: string) => new Response(null, { status: 303, headers: { Location: `/cliente/atendimento?${query}` } });

/**
 * Customer opens a service request (session checked by the database). A payment proof ("comprovante") can carry
 * its file in the same form: it is attached to the new request right away (a route, not a Server Action, so photos
 * up to 10 MB fit).
 */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return new Response(null, { status: 303, headers: { Location: "/cliente" } });
  const form = await request.formData().catch(() => null);
  const field = (key: string) => { const item = form?.get(key); return typeof item === "string" ? item.trim() : ""; };
  const kind = field("kind");
  const saleId = /^[0-9a-f-]{36}$/i.test(field("sale_id")) ? field("sale_id") : null;
  const result = await customerRpc<string>("customer_create_request", { p_token: token, p_kind: kind, p_sale_id: saleId, p_message: field("message").slice(0, 2000) });
  if (result !== "ok") return back(`erro=${encodeURIComponent(result ?? "invalid")}`);
  if (kind !== "comprovante") return back("enviado=1");
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) return back("enviado=1&anexar=1#pedidos");
  // The request just created: newest open proof request of this customer (the database orders them, newest first).
  const overview = await customerRpc<CustomerOverview>("customer_overview", { p_token: token });
  const created = overview?.requests.find((item) => item.kind === "comprovante" && item.status === "open" && Date.parse(item.created_at) > Date.now() - 5 * 60_000);
  if (!created) return back("enviado=1&anexar=1#pedidos");
  const flag = await attachCustomerFile(token, created.id, file);
  return back(`enviado=1&anexo=${flag}${flag === "1" ? "" : "&anexar=1"}#pedidos`);
}
