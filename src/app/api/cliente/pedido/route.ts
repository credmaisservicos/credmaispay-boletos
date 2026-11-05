import { customerRpc, customerToken } from "@/lib/customer/session";
import { attachCustomerFile } from "@/lib/customer/attachment";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";

const MAX_REQUEST_BYTES = 10 * 1024 * 1024 + 64 * 1024;

const back = (query: string) => new Response(null, { status: 303, headers: { Location: `/cliente/atendimento?${query}` } });

/**
 * Customer opens a service request (session checked by the database). A payment proof ("comprovante") can carry
 * its file in the same form: it is attached to the new request right away (a route, not a Server Action, so photos
 * up to 10 MB fit).
 */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return new Response(null, { status: 303, headers: { Location: "/cliente" } });
  let form: FormData;
  try { form = await readBoundedFormData(request, MAX_REQUEST_BYTES); }
  catch (error) {
    if (error instanceof BodyTooLargeError) return back("erro=too_large");
    return back("erro=invalid");
  }
  const field = (key: string) => { const item = form?.get(key); return typeof item === "string" ? item.trim() : ""; };
  const kind = field("kind");
  const saleId = /^[0-9a-f-]{36}$/i.test(field("sale_id")) ? field("sale_id") : null;
  const requestId = await customerRpc<string>("customer_create_request", { p_token: token, p_kind: kind, p_sale_id: saleId, p_message: field("message").slice(0, 2000) });
  if (!requestId || !/^[0-9a-f-]{36}$/i.test(requestId)) return back(`erro=${encodeURIComponent(requestId ?? "invalid")}`);
  if (kind !== "comprovante") return back("enviado=1");
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) return back("enviado=1&anexar=1#pedidos");
  const flag = await attachCustomerFile(token, requestId, file);
  return back(`enviado=1&anexo=${flag}${flag === "1" ? "" : "&anexar=1"}#pedidos`);
}
