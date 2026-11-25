import { customerRpc, customerToken } from "@/lib/customer/session";
import { attachCustomerFile } from "@/lib/customer/attachment";
import { prepareCustomerPaymentProof } from "@/lib/bank/payment-proof";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";

const MAX_REQUEST_BYTES = 10 * 1024 * 1024 + 64 * 1024;

/**
 * Customer opens a service request (session checked by the database). A payment proof ("comprovante") can carry
 * its file in the same form: it is attached to the new request right away (a route, not a Server Action, so photos
 * up to 10 MB fit).
 */
export async function POST(request: Request) {
  // With `Accept: application/json` (the form's background post) the target comes back as JSON, so the page keeps the typed data on an error.
  const wantsJson = request.headers.get("accept")?.includes("application/json") ?? false;
  const to = (location: string) => wantsJson ? Response.json({ location }) : new Response(null, { status: 303, headers: { Location: location } });
  const back = (query: string) => to(`/cliente/atendimento?${query}`);
  const token = await customerToken();
  if (!token) return to("/cliente");
  let form: FormData;
  try { form = await readBoundedFormData(request, MAX_REQUEST_BYTES); }
  catch (error) {
    if (error instanceof BodyTooLargeError) return back("erro=too_large");
    return back("erro=invalid");
  }
  const field = (key: string) => { const item = form?.get(key); return typeof item === "string" ? item.trim() : ""; };
  const kind = field("kind");
  const saleId = /^[0-9a-f-]{36}$/i.test(field("sale_id")) ? field("sale_id") : null;
  const message = field("message").slice(0, 2000);
  const requestId = kind === "comprovante"
    ? saleId ? await prepareCustomerPaymentProof(token, saleId, message) : "invalid"
    : await customerRpc<string>("customer_create_request", { p_token: token, p_kind: kind, p_sale_id: saleId, p_message: message });
  if (!requestId || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(requestId)) return back(`erro=${encodeURIComponent(requestId ?? "invalid")}`);
  const confirmation = `enviado=1&pedido=${encodeURIComponent(requestId)}`;
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) return back(`${confirmation}${kind === "comprovante" ? "&anexar=1" : ""}#confirmacao`);
  const flag = await attachCustomerFile(token, requestId, file);
  return back(`${confirmation}&anexo=${flag}${flag === "1" ? "" : "&anexar=1"}#confirmacao`);
}
