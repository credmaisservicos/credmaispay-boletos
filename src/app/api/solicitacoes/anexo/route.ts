import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";
import { MAX_UPLOAD_REQUEST_BYTES } from "@/lib/attachment-file.mjs";
import { removeUpload, uploadAttachment } from "@/lib/attachment-upload";
import { chatAttachmentFolder } from "@/lib/application-chat-files.mjs";

const bucket = "application-chat";
const UUID = /^[0-9a-f-]{36}$/i;

/** Store member or operator attaches a file to the application chat (user session proves access; the database registers it). */
export async function POST(request: Request) {
  const context = await getAccessContext();
  const membership = context?.membership;
  if (!context || !membership?.active) return new Response("Acesso negado.", { status: 403 });
  const role = membership.role;
  const allowed = role === "operator" ? operatorCan(membership.operator_role, "credit") : storeCan(membership, "propostas_complementar");
  if (!allowed) return new Response("Acesso negado.", { status: 403 });
  const area = role === "operator" ? "operador" : "loja";
  const query = new URL(request.url).searchParams;
  const back = (id: string, flag: string) => {
    const target = new URL(`/${area}/solicitacoes/${id}`, "http://localhost");
    // The detail page validates the list filters again. Never take a redirect path from the request.
    if (area === "loja" && query.get("application_id") === id) {
      for (const name of ["voltar", "voltarFichas"]) {
        const value = query.get(name);
        if (value && value.length <= (name === "voltar" ? 1800 : 4096)) target.searchParams.set(name, value);
      }
    }
    target.searchParams.set("anexo", flag);
    return new Response(null, { status: 303, headers: { Location: `${target.pathname}${target.search}#conversa` } });
  };
  let form: FormData;
  try { form = await readBoundedFormData(request, MAX_UPLOAD_REQUEST_BYTES); }
  catch (error) {
    // The form also sends the application in the query string, so the notice lands on the same application.
    const flag = error instanceof BodyTooLargeError ? "tamanho" : "erro";
    const applicationId = query.get("application_id") ?? "";
    return UUID.test(applicationId) ? back(applicationId, flag) : new Response(null, { status: 303, headers: { Location: `/${area}/solicitacoes?erro=anexo-${flag}` } });
  }
  const id = String(form.get("application_id") ?? "");
  if (!UUID.test(id)) return new Response("Solicitação inválida.", { status: 400 });
  // RLS: only operators and the application's store can read it.
  const { data: application } = await context.client.from("applications").select("id, store_id").eq("id", id).maybeSingle();
  const folder = application ? chatAttachmentFolder(application.store_id, application.id) : null;
  if (!folder) return new Response("Solicitação não encontrada.", { status: 404 });
  const admin = createSupabaseAdminClient();
  if (!admin) return back(id, "erro");
  const uploaded = await uploadAttachment(admin, bucket, folder, form.get("file"));
  if ("error" in uploaded) return back(id, uploaded.error);
  const { error } = await context.client.rpc("post_application_attachment", { p_application_id: id, p_object_path: uploaded.path, p_mime: uploaded.mime, p_size: uploaded.size });
  if (error) { await removeUpload(admin, bucket, uploaded.path); return back(id, "erro"); }
  return back(id, "1");
}
