import { NextResponse, type NextRequest } from "next/server";
import { publicOrigin } from "@/lib/public-origin";
import { PREVIEW_BROWSER_COOKIE, PREVIEW_ROLE_COOKIE, PREVIEW_ROLES } from "@/lib/preview/policy.mjs";
import { isPreviewEntryAvailable, type PreviewRole } from "@/lib/preview/client";
import { DEMO_PASS_COOKIE, demoTokenSecondsLeft } from "@/lib/preview/demo-link";

const ROLES: Record<string, { role: PreviewRole; home: string }> = {
  loja: { role: "store_admin", home: "/loja" },
  funcionario: { role: "store_staff", home: "/loja" },
  rua: { role: "field_agent", home: "/rua" },
  operador: { role: "operator", home: "/operador/fila" },
};

/** Starts or ends a read-only preview session. The role cookie never authenticates a real account. */
export function GET(request: NextRequest) {
  const exiting = request.nextUrl.searchParams.get("sair") === "1";
  const secure = process.env.NODE_ENV === "production";
  // Signed demo link: opens the store panel with fictitious data, only in this browser, until the link expires.
  const link = request.nextUrl.searchParams.get("link");
  if (!exiting && link) {
    const left = demoTokenSecondsLeft(link);
    if (!left) return new NextResponse("Este link de demonstração expirou. Peça um novo à CredMaisPay.", { status: 410, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    const response = NextResponse.redirect(new URL("/loja", publicOrigin(request)));
    const options = { path: "/", sameSite: "lax" as const, secure };
    response.cookies.set(DEMO_PASS_COOKIE, link, { ...options, httpOnly: true, maxAge: left });
    response.cookies.set(PREVIEW_ROLE_COOKIE, "store_admin", { ...options, httpOnly: true, maxAge: 60 * 60 * 2 });
    response.cookies.set(PREVIEW_BROWSER_COOKIE, "1", { ...options, maxAge: 60 * 60 * 2 });
    return response;
  }
  if (!exiting && !isPreviewEntryAvailable()) return new NextResponse(null, { status: 404 });

  const requestedRole = request.nextUrl.searchParams.get("papel") ?? "";
  const target = ROLES[requestedRole] ?? ROLES.loja;
  const redirectTo = exiting ? "/entrar" : target.home;
  const response = NextResponse.redirect(new URL(redirectTo, publicOrigin(request)));

  if (exiting) {
    response.cookies.set(PREVIEW_ROLE_COOKIE, "", { path: "/", expires: new Date(0), sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
    response.cookies.set(PREVIEW_BROWSER_COOKIE, "", { path: "/", expires: new Date(0), sameSite: "lax", secure: process.env.NODE_ENV === "production" });
    response.cookies.set(DEMO_PASS_COOKIE, "", { path: "/", expires: new Date(0), sameSite: "lax", httpOnly: true, secure });
    return response;
  }

  if (!PREVIEW_ROLES.includes(target.role)) return new NextResponse(null, { status: 404 });
  const cookieOptions = { path: "/", maxAge: 60 * 60 * 2, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production" };
  response.cookies.set(PREVIEW_ROLE_COOKIE, target.role, { ...cookieOptions, httpOnly: true });
  response.cookies.set(PREVIEW_BROWSER_COOKIE, "1", cookieOptions);
  return response;
}
