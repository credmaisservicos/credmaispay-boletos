import { getAccessContext } from "@/lib/auth/access";
import { addSupportAttachment } from "@/lib/support-attachments";
import { supportId, supportListQuery } from "@/lib/support-form-state";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";
import { MAX_UPLOAD_REQUEST_BYTES } from "@/lib/attachment-file.mjs";

/** Operator or store member attaches a file to a support ticket (user session proves access; the database registers it). */
export async function POST(request: Request) {
  const context = await getAccessContext();
  const role = context?.membership?.active ? context.membership.role : null;
  if (!context || !role || !["operator", "store_admin", "store_staff"].includes(role)) return new Response("Acesso negado.", { status: 403 });
  const area = role === "operator" ? "operador" : "loja";
  const params = new URL(request.url).searchParams;
  const back = (id: string, flag: string) => {
    const query = new URLSearchParams({ anexo: flag, retorno: supportListQuery(params.get("retorno") ?? "", area === "operador") });
    return new Response(null, { status: 303, headers: { Location: `/${area}/suporte/${id}?${query}#conversa` } });
  };
  let form: FormData;
  try { form = await readBoundedFormData(request, MAX_UPLOAD_REQUEST_BYTES); }
  catch (error) {
    // The form also sends the ticket in the query string, so the notice lands on the same ticket.
    const flag = error instanceof BodyTooLargeError ? "tamanho" : "erro";
    const ticketId = params.get("ticket_id") ?? "";
    return supportId(ticketId) ? back(ticketId, flag) : new Response(null, { status: 303, headers: { Location: `/${area}/suporte?erro=anexo-${flag}` } });
  }
  const id = String(form.get("ticket_id") ?? "");
  if (!supportId(id)) return new Response("Chamado inválido.", { status: 400 });
  const result = await addSupportAttachment(context.client, id, form.get("file"));
  if (result === "not-found") return new Response("Chamado não encontrado.", { status: 404 });
  return back(id, result);
}
