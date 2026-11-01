import { NextResponse, type NextRequest } from "next/server";
import { publicOrigin } from "@/lib/public-origin";
import { PREVIEW_ROLE_COOKIE, isPreviewMode, type PreviewRole } from "@/lib/preview/client";

const ROLES: Record<string, { role: PreviewRole; home: string }> = {
  loja: { role: "store_admin", home: "/loja" },
  funcionario: { role: "store_staff", home: "/loja" },
};

/** Development-only switch between store profiles in the local preview. The operator panel is reached at /operador. */
export function GET(request: NextRequest) {
  if (!isPreviewMode()) return new NextResponse(null, { status: 404 });
  const target = ROLES[request.nextUrl.searchParams.get("papel") ?? ""] ?? ROLES.loja;
  const response = NextResponse.redirect(new URL(target.home, publicOrigin(request)));
  response.cookies.set(PREVIEW_ROLE_COOKIE, target.role, { path: "/", sameSite: "lax", httpOnly: true });
  return response;
}
