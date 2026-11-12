import { getAccessContext } from "@/lib/auth/access";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";
import { MAX_UPLOAD_REQUEST_BYTES } from "@/lib/attachment-file.mjs";
import { removeUpload, uploadAttachment } from "@/lib/attachment-upload";

const bucket = "customer-attachments";
const back = (id: string, flag: string) => new Response(null, { status: 303, headers: { Location: `/operador/atendimentos?pedido=${id}&anexo=${flag}#detalhe` } });

/** Operator attaches a file to the reply of a customer request (operator session; the database registers it). */
export async function POST(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  let form: FormData;
  try { form = await readBoundedFormData(request, MAX_UPLOAD_REQUEST_BYTES); }
  catch (error) { return new Response(null, { status: 303, headers: { Location: `/operador/atendimentos?anexo=${error instanceof BodyTooLargeError ? "tamanho" : "erro"}` } }); }
  const id = String(form.get("request_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Pedido inválido.", { status: 400 });
  // RLS: the operator session must be able to read the request before anything is stored.
  const { data: row } = await context.client.from("customer_requests").select("cpf").eq("id", id).maybeSingle();
  if (!row?.cpf) return new Response("Pedido não encontrado.", { status: 404 });
  const admin = createSupabaseAdminClient();
  if (!admin) return back(id, "erro");
  const uploaded = await uploadAttachment(admin, bucket, row.cpf, form.get("file"));
  if ("error" in uploaded) return back(id, uploaded.error);
  const { error } = await context.client.rpc("register_operator_request_attachment", { p_request_id: id, p_object_path: uploaded.path, p_mime: uploaded.mime, p_size: uploaded.size });
  if (error) { await removeUpload(admin, bucket, uploaded.path); return back(id, "erro"); }
  return back(id, "1");
}
