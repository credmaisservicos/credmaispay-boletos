import { NextResponse } from "next/server";
import { customerToken } from "@/lib/customer/session";
import { attachCustomerFile } from "@/lib/customer/attachment";

/** Customer attaches a file to one of their requests (session and ownership checked by the database). */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return NextResponse.redirect(new URL("/cliente", request.url), 303);
  const form = await request.formData().catch(() => null);
  const flag = await attachCustomerFile(token, String(form?.get("request_id") ?? ""), form?.get("file"));
  return new Response(null, { status: 303, headers: { Location: `/cliente/atendimento?anexo=${flag}` } });
}
