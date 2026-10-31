import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";

export async function proxy(request: NextRequest) {
  const panelRedirect = panelHostRedirect(request);
  if (panelRedirect) return panelRedirect;
  const config = getPublicSupabaseConfig();
  if (!config) return previewAreaRole(request);

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  await supabase.auth.getClaims();
  return response;
}

/**
 * Production keeps the two panels on separate hosts (ADMIN_HOST for the operator, STORE_HOST for
 * stores). Each host has its own session cookie, and an area opened on the wrong host is redirected
 * to its own host. Without both variables (local development) nothing changes.
 */
function panelHostRedirect(request: NextRequest) {
  const adminHost = process.env.ADMIN_HOST?.toLowerCase();
  const storeHost = process.env.STORE_HOST?.toLowerCase();
  if (!adminHost || !storeHost) return null;
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0].trim().split(":")[0].toLowerCase();
  const { pathname, search } = request.nextUrl;
  const to = (targetHost: string, path: string) => NextResponse.redirect(new URL(`https://${targetHost}${path}`), 308);

  if (host === storeHost) {
    if (pathname === "/operador" || pathname.startsWith("/operador/")) return to(adminHost, `${pathname}${search}`);
    if (pathname === "/") return to(storeHost, "/loja");
  } else if (host === adminHost) {
    if (pathname === "/loja" || pathname.startsWith("/loja/")) return to(storeHost, `${pathname}${search}`);
    if (pathname === "/") return to(adminHost, "/operador/fila");
  }
  return null;
}

/**
 * Local preview only (`next dev` without Supabase): the operator and store panels are separate,
 * so the area being opened fixes the fictitious role for the page and its server actions.
 * Keep the cookie name in sync with PREVIEW_ROLE_COOKIE in src/lib/preview/client.ts.
 */
function previewAreaRole(request: NextRequest) {
  if (process.env.NODE_ENV !== "development") return NextResponse.next({ request });
  const path = request.nextUrl.pathname;
  const current = request.cookies.get("cmp_preview_role")?.value;
  const wanted = path.startsWith("/operador")
    ? "operator"
    : path.startsWith("/loja") && (current === "operator" || !current) ? "store_admin" : null;
  if (!wanted || wanted === current) return NextResponse.next({ request });
  request.cookies.set("cmp_preview_role", wanted);
  const response = NextResponse.next({ request });
  response.cookies.set("cmp_preview_role", wanted, { path: "/", sameSite: "lax", httpOnly: true });
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
