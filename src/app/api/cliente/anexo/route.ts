import { NextResponse } from "next/server";
import { publicOrigin } from "@/lib/public-origin";
import { customerToken } from "@/lib/customer/session";
import { attachCustomerFile } from "@/lib/customer/attachment";
import { BodyTooLargeError, readBoundedBody } from "@/lib/http/bounded-body";

const MAX_REQUEST_BYTES = 10 * 1024 * 1024 + 64 * 1024;

/** Customer attaches a file to one of their requests (session and ownership checked by the database). */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return NextResponse.redirect(new URL("/cliente", publicOrigin(request)), 303);
  let form: FormData;
  let body: Uint8Array;
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data;")) {
    return new Response(null, { status: 303, headers: { Location: "/cliente/atendimento?anexo=erro" } });
  }
  try {
    const incoming = await readBoundedBody(request, MAX_REQUEST_BYTES);
    body = new Uint8Array(incoming.byteLength);
    body.set(incoming);
    form = await new Request(request.url, { method: "POST", headers: { "content-type": contentType }, body: body.buffer as ArrayBuffer }).formData();
  }
  catch (error) {
    const attachment = error instanceof BodyTooLargeError ? "too_large" : "erro";
    return new Response(null, { status: 303, headers: { Location: `/cliente/atendimento?anexo=${attachment}` } });
  }
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (backendURL) {
    try {
      const base = new URL(backendURL);
      if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error("invalid internal Go backend URL");
      const upstream = await fetch(new URL("/api/cliente/anexo", base), {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": contentType },
        body,
        duplex: "half",
        cache: "no-store",
        redirect: "manual",
        signal: request.signal,
      } as RequestInit & { duplex: "half" });
      const location = upstream.headers.get("location") ?? "";
      if (upstream.status === 303 && /^\/cliente\/atendimento\?anexo=(?:1|tipo|limite|erro|too_large)$/.test(location)) {
        return new Response(null, { status: 303, headers: { Location: location } });
      }
      await upstream.body?.cancel().catch(() => undefined);
    } catch {
      // Once Go receives an upload, retrying through Next could duplicate a successful write with a lost response.
      return new Response(null, { status: 303, headers: { Location: "/cliente/atendimento?anexo=erro" } });
    }
    return new Response(null, { status: 303, headers: { Location: "/cliente/atendimento?anexo=erro" } });
  }
  const flag = await attachCustomerFile(token, String(form?.get("request_id") ?? ""), form?.get("file"), String(form?.get("previous_id") ?? "") || undefined);
  return new Response(null, { status: 303, headers: { Location: `/cliente/atendimento?anexo=${flag}` } });
}
