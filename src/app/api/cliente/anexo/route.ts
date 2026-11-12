import { NextResponse } from "next/server";
import { publicOrigin } from "@/lib/public-origin";
import { customerToken } from "@/lib/customer/session";
import { attachCustomerFile } from "@/lib/customer/attachment";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";

const MAX_REQUEST_BYTES = 10 * 1024 * 1024 + 64 * 1024;

/** Customer attaches a file to one of their requests (session and ownership checked by the database). */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return NextResponse.redirect(new URL("/cliente", publicOrigin(request)), 303);
  let form: FormData;
  try { form = await readBoundedFormData(request, MAX_REQUEST_BYTES); }
  catch (error) {
    const attachment = error instanceof BodyTooLargeError ? "too_large" : "erro";
    return new Response(null, { status: 303, headers: { Location: `/cliente/atendimento?anexo=${attachment}` } });
  }
  const flag = await attachCustomerFile(token, String(form?.get("request_id") ?? ""), form?.get("file"), String(form?.get("previous_id") ?? "") || undefined);
  return new Response(null, { status: 303, headers: { Location: `/cliente/atendimento?anexo=${flag}` } });
}
