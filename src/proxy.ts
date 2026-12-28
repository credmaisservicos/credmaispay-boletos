import { createHash, randomBytes } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";
import { configuredHosts, publicAppHosts } from "@/lib/public-app-hosts";
import { DEMO_PASS_COOKIE, demoTokenSecondsLeft } from "@/lib/preview/demo-link";
import { isAllowedPreviewRequest, PREVIEW_BROWSER_COOKIE, PREVIEW_ROLE_COOKIE, PREVIEW_ROLES, shouldUsePreview } from "@/lib/preview/policy.mjs";
import { sealQuery } from "@/lib/security/document-ref.mjs";
import { storeDownloadHeaders } from "@/lib/store/active-unit.mjs";
import { isYearEndMaintenanceActive, YEAR_END_MAINTENANCE_ENDS_AT } from "@/lib/maintenance/year-end";
import { THEME_INIT_SCRIPT } from "@/lib/ui/theme";

const CSP_REPORT_ONLY = "Content-Security-Policy-Report-Only";
export async function proxy(request: NextRequest) {
  if (!allowsBrowserWrite(request)) return new NextResponse("Origem da solicitação inválida.", { status: 403 });
  if (isYearEndMaintenanceActive() && !isMaintenanceSystemPath(request.nextUrl.pathname) && !isOperatorAdminRequest(request)) {
    if (request.nextUrl.pathname === "/recesso") return NextResponse.next({ request });
    if (/^\/api(?:\/|$)/.test(request.nextUrl.pathname)) {
      const retryAfter = Math.max(1, Math.ceil((YEAR_END_MAINTENANCE_ENDS_AT - Date.now()) / 1000));
      return NextResponse.json({ error: "system_maintenance", message: "O sistema está em manutenção até 2 de janeiro de 2027." }, {
        status: 503,
        headers: { "Cache-Control": "no-store", "Retry-After": String(retryAfter) },
      });
    }
    if (isSafeMethod(request.method)) {
      const destination = new URL("/recesso", request.url);
      const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0].trim();
      const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
      if (forwardedProtocol === "https" && forwardedHost && forwardedHost !== destination.host) destination.protocol = "http:";
      const response = NextResponse.rewrite(destination, { headers: { "Cache-Control": "no-store" } });
      return privateLinkHeaders(request, response);
    }
    return new NextResponse("O sistema está em manutenção até 2 de janeiro de 2027.", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": String(Math.max(1, Math.ceil((YEAR_END_MAINTENANCE_ENDS_AT - Date.now()) / 1000))) },
    });
  }
  const policy = documentPolicy(request);
  const next = (headers?: Headers | null) => {
    if (!policy) return privateLinkHeaders(request, headers ? NextResponse.next({ request: { headers } }) : NextResponse.next({ request }));
    const requestHeaders = new Headers(headers ?? request.headers);
    requestHeaders.delete("Content-Security-Policy");
    requestHeaders.set(CSP_REPORT_ONLY, policy);
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set(CSP_REPORT_ONLY, policy);
    // Preserve the nonce-bound HTML at the edge, including when an email appears in a panel.
    response.headers.set("Cache-Control", "private, no-cache, no-store, max-age=0, must-revalidate, no-transform");
    return privateLinkHeaders(request, response);
  };
  const config = getPublicSupabaseConfig();
  const localSandbox = process.env.NODE_ENV === "development" && !config;
  const role = request.cookies.get(PREVIEW_ROLE_COOKIE)?.value ?? null;
  // A signed demo link (operator > Link de demonstração) turns the store preview on for this browser only.
  const demoPass = role !== "operator" && demoTokenSecondsLeft(request.cookies.get(DEMO_PASS_COOKIE)?.value) > 0;
  const demoEnabled = process.env.ENABLE_PRODUCTION_DEMO_PREVIEW === "true" || demoPass;
  const previewActive = shouldUsePreview({
    nodeEnv: process.env.NODE_ENV,
    supabaseConfigured: Boolean(config),
    demoEnabled,
    role,
  });
  const clearDemoSessionCookies = process.env.NODE_ENV === "production"
    && !previewActive
    && (request.cookies.has(PREVIEW_ROLE_COOKIE) || request.cookies.has(PREVIEW_BROWSER_COOKIE) || request.cookies.has(DEMO_PASS_COOKIE));

  // A demo cookie may only read the panel UI. Deny writes, APIs and customer/payment routes
  // before they reach Server Actions, route handlers, Supabase or external providers.
  // Locally, with no database configured, the explicit customer demo can coexist with the store preview.
  const localCustomerPreview = localSandbox && demoEnabled && isSafeMethod(request.method)
    && (request.nextUrl.pathname === "/cliente" || request.nextUrl.pathname.startsWith("/cliente/"));
  if (previewActive && !localCustomerPreview && !isAllowedPreviewRequest(request.method, request.nextUrl.pathname, localSandbox)) {
    return new NextResponse("A demonstração é somente leitura.", { status: isSafeMethod(request.method) ? 404 : 403 });
  }

  const panelRedirect = panelHostRedirect(request, Boolean(config));
  if (panelRedirect) return clearDemoCookies(panelRedirect, clearDemoSessionCookies);
  if (localSandbox) {
    const response = previewAreaRole(request, next);
    return previewActive ? refreshDemoCookies(response, null) : response;
  }
  if (previewActive) {
    return refreshDemoCookies(next(), role);
  }
  if (!config) return clearDemoCookies(previewAreaRole(request, next), clearDemoSessionCookies);

  const resume = () => {
    const headers = isSafeMethod(request.method) ? storeDownloadHeaders(request.nextUrl, request.headers) : null;
    return next(headers);
  };
  let response = resume();
  const supabase = createServerClient(config.url, config.publishableKey, {
    global: { fetch: serverFetch },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = resume();
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data: claims } = await supabase.auth.getClaims();
  // Old links and typed searches with a full CPF/CNPJ in the query: a real HTTP redirect to the sealed reference,
  // before any page renders (a redirect from a streamed page would only be a meta refresh).
  const sealed = claims?.claims && isSafeMethod(request.method) ? sealQuery(request.nextUrl.pathname, request.nextUrl.searchParams) : null;
  if (sealed !== null) {
    // Absolute Location on the public host (a relative one throws "Invalid URL"; request.url carries the container address).
    const moved = NextResponse.redirect(new URL(`${request.nextUrl.pathname}?${sealed}`, proxyPublicOrigin(request)), 307);
    response.cookies.getAll().forEach((cookie) => moved.cookies.set(cookie));
    return clearDemoCookies(moved, clearDemoSessionCookies);
  }
  // The operator page that shows a demo link, opened without an operator session (the link was copied
  // from the address bar): send the visitor to the demo itself instead of the login.
  const demoLink = request.nextUrl.searchParams.get("link");
  if (!claims?.claims && request.nextUrl.pathname === "/operador/demonstracao" && demoLink && demoTokenSecondsLeft(demoLink) > 0 && process.env.STORE_HOST) {
    return NextResponse.redirect(new URL(`https://${process.env.STORE_HOST}/previa?link=${encodeURIComponent(demoLink)}`), 307);
  }
  return clearDemoCookies(response, clearDemoSessionCookies);
}

function isMaintenanceSystemPath(pathname: string) {
  return pathname === "/api/ready" || /^\/api\/(?:webhooks|cron)(?:\/|$)/.test(pathname);
}

function isOperatorAdminRequest(request: NextRequest) {
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host)
    .split(",")[0].trim().split(":")[0].toLowerCase();
  if (!configuredHosts("ADMIN_HOST", "ADMIN_HOST_ALIASES").includes(host)) return false;
  const path = request.nextUrl.pathname;
  if (path === "/" || /^\/(?:operador|entrar)(?:\/|$)/.test(path)
    || ["/definir-senha", "/recuperar-senha", "/recesso"].includes(path)) return true;
  return /^\/api\/(?:operador|consultas|contratos-loja|documentos|suporte\/anexo|solicitacoes\/anexo)(?:\/|$)/.test(path);
}

/** Store signup links carry a secret token: never indexed, cached or sent as referrer (next.config covers the other token routes). */
function privateLinkHeaders(request: NextRequest, response: NextResponse) {
  if (!/^\/cadastro-loja\/(acompanhar\/)?[A-Za-z0-9_-]{32}\/?$/.test(request.nextUrl.pathname)) return response;
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  // Keep the stricter nonce policy (no-transform) when the CSP branch already set it.
  if (!response.headers.get("Cache-Control")?.includes("no-store")) response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

function documentPolicy(request: NextRequest) {
  // Next assigns the request nonce while rendering. Cached pages and prefetch responses have no matching nonce.
  if (request.method !== "GET" || !request.headers.get("accept")?.includes("text/html")
    || request.headers.has("next-router-prefetch")
    || !/^\/(operador|loja|unidades|cliente|rua|entrar|definir-senha|recuperar-senha|cadastro-loja|ficha|pagar|recibo|c|identidade|enviar)(\/|$)/.test(request.nextUrl.pathname)) return null;
  const nonce = randomBytes(16).toString("base64");
  const themeHash = createHash("sha256").update(THEME_INIT_SCRIPT).digest("base64");
  const config = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabase = config && /^https?:\/\//.test(config) ? URL.parse(config) : null;
  const api = supabase ? ` ${supabase.origin}` : "";
  const realtime = supabase ? ` ${supabase.protocol === "https:" ? "wss:" : "ws:"}//${supabase.host}` : "";
  const turnstile = process.env.TURNSTILE_SITE_KEY && /^\/(ficha(\/|$)|cliente\/?$)/.test(request.nextUrl.pathname)
    ? " https://challenges.cloudflare.com" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'sha256-${themeHash}'${turnstile}${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    `img-src 'self' blob: data:${api}`,
    `connect-src 'self'${api}${realtime}${turnstile}`,
    "media-src 'self' blob:",
    `frame-src 'self' blob:${api}${turnstile}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function allowsBrowserWrite(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (isSafeMethod(request.method) || /^\/api\/(webhooks|cron)(\/|$)/.test(path)
    || !/^\/(api|c|pagar)(\/|$)/.test(path)) return true;
  const origin = request.headers.get("origin");
  if (!origin && (path === "/api/v1/produtos" || path === "/api/v1/clientes") && request.method === "POST" && !request.headers.has("cookie")
    && /^Bearer cmp_(live|test)_[A-Za-z0-9_-]{43}$/i.test(request.headers.get("authorization") ?? "")) return true;
  if (!origin) return false;
  const panelHosts = publicAppHosts();
  if (panelHosts.some(host => origin === `https://${host.toLowerCase()}`)) return true;
  if (!panelHosts.length && process.env.APP_URL) {
    try {
      const configured = new URL(process.env.APP_URL);
      if (configured.protocol === "https:" && origin === configured.origin) return true;
    } catch { /* Ignore an invalid configured origin. */ }
  }
  const localHost = request.headers.get("host") ?? request.nextUrl.host;
  return process.env.NODE_ENV !== "production" && /^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(localHost)
    && origin === `${request.nextUrl.protocol}//${localHost}`;
}

function isSafeMethod(method: string) {
  return ["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
}

/** Same rule as publicOrigin() (src/lib/public-origin.ts, server-only): configured app host, else APP_URL. */
function proxyPublicOrigin(request: NextRequest) {
  const allowed = publicAppHosts();
  const forwarded = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0].trim().split(":")[0].toLowerCase();
  if (allowed.includes(forwarded)) return `https://${forwarded}`;
  if (allowed.length) return `https://${allowed[0]}`;
  if (process.env.APP_URL) return new URL(process.env.APP_URL).origin;
  return request.nextUrl.origin;
}

function refreshDemoCookies(response: NextResponse, role: string | null) {
  const options = { path: "/", maxAge: 60 * 60 * 2, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production" };
  if (role && PREVIEW_ROLES.includes(role)) response.cookies.set(PREVIEW_ROLE_COOKIE, role, { ...options, httpOnly: true });
  response.cookies.set(PREVIEW_BROWSER_COOKIE, "1", options);
  return response;
}

function clearDemoCookies(response: NextResponse, shouldClear: boolean) {
  if (shouldClear) {
    response.cookies.set(PREVIEW_ROLE_COOKIE, "", {
      path: "/",
      expires: new Date(0),
      sameSite: "lax",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
    });
    response.cookies.set(DEMO_PASS_COOKIE, "", { path: "/", expires: new Date(0), sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
    response.cookies.set(PREVIEW_BROWSER_COOKIE, "", {
      path: "/",
      expires: new Date(0),
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
  }
  return response;
}

/**
 * Production separates operator, store and customer apps. Legacy hosts continue serving old links.
 */
function panelHostRedirect(request: NextRequest, configured: boolean) {
  const adminHost = process.env.ADMIN_HOST?.toLowerCase();
  const storeHost = process.env.STORE_HOST?.toLowerCase();
  const customerHost = process.env.CUSTOMER_HOST?.toLowerCase();
  if (!adminHost || !storeHost) return null;
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0].trim().split(":")[0].toLowerCase();
  const storeAliases = configuredHosts("STORE_HOST_ALIASES");
  const adminHosts = configuredHosts("ADMIN_HOST", "ADMIN_HOST_ALIASES");
  const storeHosts = configuredHosts("STORE_HOST", "STORE_HOST_ALIASES");
  const { pathname, search } = request.nextUrl;
  if (pathname === "/" && !configured) return null;
  const to = (targetHost: string, path: string) => NextResponse.redirect(new URL(`https://${targetHost}${path}`), 308);

  if (customerHost && host === customerHost) {
    if (pathname === "/") return to(customerHost, `/cliente${search}`);
    if (pathname === "/operador" || pathname.startsWith("/operador/")) return to(adminHost, `${pathname}${search}`);
    if (pathname === "/loja" || pathname.startsWith("/loja/") || pathname === "/rua" || pathname.startsWith("/rua/")) return to(storeHost, `${pathname}${search}`);
  } else if (storeHosts.includes(host)) {
    if (pathname === "/operador" || pathname.startsWith("/operador/")) return to(adminHost, `${pathname}${search}`);
    if (!storeAliases.includes(host) && customerHost && (pathname === "/cliente" || pathname.startsWith("/cliente/"))) return to(customerHost, `${pathname}${search}`);
    if (pathname === "/") return to(host, "/loja");
    if (storeAliases.includes(host) && (pathname === "/loja" || pathname.startsWith("/loja/") || pathname === "/rua" || pathname.startsWith("/rua/"))) return to(storeHost, `${pathname}${search}`);
  } else if (adminHosts.includes(host)) {
    if (pathname === "/loja" || pathname.startsWith("/loja/") || pathname === "/rua" || pathname.startsWith("/rua/")) return to(storeHost, `${pathname}${search}`);
    if (customerHost && (pathname === "/cliente" || pathname.startsWith("/cliente/"))) return to(customerHost, `${pathname}${search}`);
    if (pathname === "/") return to(host === adminHost ? adminHost : host, `/operador${search}`);
    if (host !== adminHost && (pathname === "/operador" || pathname.startsWith("/operador/"))) return to(adminHost, `${pathname}${search}`);
  }
  return null;
}

/**
 * Local preview only (`next dev` without Supabase): the operator and store panels are separate,
 * so the area being opened fixes the fictitious role for the page and its server actions.
 * Keep the cookie name in sync with PREVIEW_ROLE_COOKIE in src/lib/preview/client.ts.
 */
function previewAreaRole(request: NextRequest, next: () => NextResponse) {
  if (process.env.NODE_ENV !== "development") return next();
  const path = request.nextUrl.pathname;
  const current = request.cookies.get("cmp_preview_role")?.value;
  const wanted = path.startsWith("/operador")
    ? "operator"
    : path.startsWith("/loja") && (current === "operator" || !current) ? "store_admin" : null;
  if (!wanted || wanted === current) return next();
  request.cookies.set("cmp_preview_role", wanted);
  const response = next();
  response.cookies.set("cmp_preview_role", wanted, { path: "/", sameSite: "lax", httpOnly: true });
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|credcompras-site/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
