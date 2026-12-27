import { getAccessContext } from "@/lib/auth/access";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { BodyTooLargeError, readBoundedBody, readBoundedFormData } from "@/lib/http/bounded-body";
import { MAX_UPLOAD_REQUEST_BYTES } from "@/lib/attachment-file.mjs";
import { removeUpload, uploadAttachment } from "@/lib/attachment-upload";

const bucket = "customer-attachments";
const back = (id: string, flag: string) => new Response(null, { status: 303, headers: { Location: `/operador/atendimentos?pedido=${id}&anexo=${flag}#detalhe` } });

/** Operator attaches a file to the reply of a customer request (operator session; the database registers it). */
export async function POST(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (backendURL) {
    const { data: { session } } = await context.client.auth.getSession();
    if (!session?.access_token) return new Response("Acesso negado.", { status: 403 });
    let body: Uint8Array;
    try { body = await readBoundedBody(request, MAX_UPLOAD_REQUEST_BYTES); }
    catch (error) {
      const flag = error instanceof BodyTooLargeError ? "tamanho" : "erro";
      const requestId = new URL(request.url).searchParams.get("request_id") ?? "";
      return /^[0-9a-f-]{36}$/i.test(requestId) ? back(requestId, flag) : new Response(null, { status: 303, headers: { Location: `/operador/atendimentos?anexo=${flag}` } });
    }
    const bodyBuffer = new ArrayBuffer(body.byteLength);
    new Uint8Array(bodyBuffer).set(body);
    try {
      const base = new URL(backendURL);
      if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error("invalid internal Go backend URL");
      const incoming = new URL(request.url);
      const upstream = await fetch(new URL(`/api/operador/atendimentos/anexo${incoming.search}`, base), {
        method: "POST",
        headers: { authorization: `Bearer ${session.access_token}`, "content-type": request.headers.get("content-type") ?? "" },
        body: bodyBuffer,
        cache: "no-store",
        redirect: "manual",
        signal: request.signal,
      });
      const headers = new Headers();
      for (const name of ["cache-control", "content-type", "location"]) {
        const value = upstream.headers.get(name);
        if (value) headers.set(name, value);
      }
      return new Response(upstream.body, { status: upstream.status, headers });
    } catch {
      return new Response("Não foi possível anexar o arquivo.", { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  }
  let form: FormData;
  try { form = await readBoundedFormData(request, MAX_UPLOAD_REQUEST_BYTES); }
  catch (error) {
    // The form also sends the request in the query string, so the notice lands on the same request.
    const flag = error instanceof BodyTooLargeError ? "tamanho" : "erro";
    const requestId = new URL(request.url).searchParams.get("request_id") ?? "";
    return /^[0-9a-f-]{36}$/i.test(requestId) ? back(requestId, flag) : new Response(null, { status: 303, headers: { Location: `/operador/atendimentos?anexo=${flag}` } });
  }
  const id = String(form.get("request_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Pedido inválido.", { status: 400 });
  // RLS: the operator session must be able to read the request before anything is stored.
  const { data: row } = await context.client.from("customer_requests").select("id").eq("id", id).maybeSingle();
  if (!row) return new Response("Pedido não encontrado.", { status: 404 });
  const admin = createSupabaseAdminClient();
  if (!admin) return back(id, "erro");
  // Same key layout as the customer flow: no CPF in object keys.
  const uploaded = await uploadAttachment(admin, bucket, `requests/${id.toLowerCase()}`, form.get("file"));
  if ("error" in uploaded) return back(id, uploaded.error);
  const { error } = await context.client.rpc("register_operator_request_attachment", { p_request_id: id, p_object_path: uploaded.path, p_mime: uploaded.mime, p_size: uploaded.size });
  if (error) { await removeUpload(admin, bucket, uploaded.path); return back(id, "erro"); }
  return back(id, "1");
}
