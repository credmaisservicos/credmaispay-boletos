import { getAccessContext } from "@/lib/auth/access";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";
import { MAX_UPLOAD_REQUEST_BYTES } from "@/lib/attachment-file.mjs";
import { removeUpload, uploadAttachment } from "@/lib/attachment-upload";

const bucket = "support-attachments";

/** Operator or store member attaches a file to a support ticket (user session proves access; the database registers it). */
export async function POST(request: Request) {
  const context = await getAccessContext();
  const role = context?.membership?.active ? context.membership.role : null;
  if (!context || !role || !["operator", "store_admin", "store_staff"].includes(role)) return new Response("Acesso negado.", { status: 403 });
  const area = role === "operator" ? "operador" : "loja";
  let form: FormData;
  try { form = await readBoundedFormData(request, MAX_UPLOAD_REQUEST_BYTES); }
  catch (error) { return new Response(null, { status: 303, headers: { Location: `/${area}/suporte?anexo=${error instanceof BodyTooLargeError ? "tamanho" : "erro"}` } }); }
  const id = String(form.get("ticket_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Chamado inválido.", { status: 400 });
  const back = (flag: string) => new Response(null, { status: 303, headers: { Location: `/${area}/suporte/${id}?anexo=${flag}#conversa` } });
  // RLS: only the ticket's store or an operator can read it.
  const { data: ticket } = await context.client.from("support_tickets").select("store_id").eq("id", id).maybeSingle();
  if (!ticket?.store_id) return new Response("Chamado não encontrado.", { status: 404 });
  const admin = createSupabaseAdminClient();
  if (!admin) return back("erro");
  const uploaded = await uploadAttachment(admin, bucket, ticket.store_id, form.get("file"));
  if ("error" in uploaded) return back(uploaded.error);
  const { error } = await context.client.rpc("register_support_attachment", { p_ticket_id: id, p_object_path: uploaded.path, p_file_name: uploaded.name, p_mime: uploaded.mime, p_size: uploaded.size });
  if (error) { await removeUpload(admin, bucket, uploaded.path); return back("erro"); }
  return back("1");
}
