import { customerRpc, customerToken } from "@/lib/customer/session";

/** The customer's own data as JSON (LGPD access/portability; the database checks the session). */
export async function GET() {
  const token = await customerToken();
  if (!token) return new Response("Entre no app para baixar seus dados.", { status: 401 });
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (backendURL) {
    try {
      const base = new URL(backendURL);
      if (["http:", "https:"].includes(base.protocol) && !base.username && !base.password && !base.search && !base.hash) {
        const result = await fetch(new URL("/api/cliente/meus-dados", base), {
          headers: { authorization: `Bearer ${token}` },
          cache: "no-store",
          redirect: "manual",
          signal: AbortSignal.timeout(5_000),
        });
        const contentType = result.headers.get("content-type") ?? "";
        if ((result.status === 200 && contentType.toLowerCase().startsWith("application/json"))
          || (result.status === 401 && contentType.toLowerCase().startsWith("text/plain"))) {
          const body = await result.arrayBuffer();
          if (result.status === 401 || isJSON(body)) {
            const headers = new Headers();
            for (const name of ["content-type", "content-disposition", "cache-control"]) {
              const value = result.headers.get(name);
              if (value) headers.set(name, value);
            }
            return new Response(body, { status: result.status, headers });
          }
        }
      }
    } catch {
      // Keep the existing token-checked RPC available while Go is unavailable.
    }
  }
  const data = await customerRpc<unknown>("customer_self_export", { p_token: token });
  if (!data) return new Response("Sessão expirada.", { status: 401 });
  return new Response(JSON.stringify(data, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": "attachment; filename=\"meus-dados-credmaispay.json\"", "Cache-Control": "no-store" } });
}

function isJSON(body: ArrayBuffer) {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(body));
    return value !== null && typeof value === "object" && !Array.isArray(value);
  } catch {
    return false;
  }
}
