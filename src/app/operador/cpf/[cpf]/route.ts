import { NextResponse, type NextRequest } from "next/server";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { publicOrigin } from "@/lib/public-origin";
import { cpfHref } from "@/lib/security/document-ref.mjs";

/** Old address with the CPF in the path: a real HTTP redirect (no streamed page) to the opaque reference. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ cpf: string }> }) {
  const cpf = (await params).cpf.replace(/\D/g, "");
  if (cpf.length !== 11) return new NextResponse("Not found", { status: 404 });
  const { membership } = await requireOperator();
  if (!operatorCan(membership.operator_role, "credit")) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(new URL(cpfHref(cpf, new URL(request.url).search), publicOrigin(request)), 307);
}
