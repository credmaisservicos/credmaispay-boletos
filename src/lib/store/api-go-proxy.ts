import "server-only";

export type StoreApiListResource = "vendas" | "antecipacoes" | "produtos" | "clientes" | "parcelas";

export async function proxyStoreApiList(request: Request, resource: StoreApiListResource, fallback: () => Promise<Response>) {
  const incoming = new URL(request.url);
  const path = incoming.pathname === "/api/v1/catalogo" ? incoming.pathname : `/api/v1/${resource}`;
  return proxyStoreApiRequest(request, path, fallback);
}

export async function proxyStoreApiLookup(request: Request, fallback: () => Promise<Response>) {
  return proxyStoreApiRequest(request, new URL(request.url).pathname, fallback);
}

export async function proxyStoreApiImport(request: Request, resource: "produtos" | "clientes", fallback: () => Promise<Response>) {
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (!backendURL) return fallback();
  try {
    const base = new URL(backendURL);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error("invalid internal Go backend URL");
    const incoming = new URL(request.url);
    const init: RequestInit & { duplex: "half" } = {
      method: "POST",
      headers: {
        authorization: request.headers.get("authorization") ?? "",
        "cf-connecting-ip": request.headers.get("cf-connecting-ip") ?? "",
        "content-type": request.headers.get("content-type") ?? "",
        "idempotency-key": request.headers.get("idempotency-key") ?? "",
        ...(resource === "clientes"
          ? { "x-legal-basis-confirmed": request.headers.get("x-legal-basis-confirmed") ?? "" }
          : {}),
      },
      body: request.body,
      duplex: "half",
      cache: "no-store",
      redirect: "manual",
      signal: request.signal,
    };
    const upstream = await fetch(new URL(`${incoming.pathname}${incoming.search}`, base), init);
    return proxyStoreApiResponse(upstream);
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

async function proxyStoreApiRequest(request: Request, path: string, fallback: () => Promise<Response>) {
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (!backendURL) return fallback();
  let upstream: Response;
  try {
    const base = new URL(backendURL);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error("invalid internal Go backend URL");
    const incoming = new URL(request.url);
    upstream = await fetch(new URL(`${path}${incoming.search}`, base), {
      method: "GET",
      headers: {
        authorization: request.headers.get("authorization") ?? "",
        "cf-connecting-ip": request.headers.get("cf-connecting-ip") ?? "",
      },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(5_000)]),
    });
  } catch {
    return fallback();
  }
  if (upstream.status >= 500) {
    await upstream.body?.cancel();
    return fallback();
  }
  return proxyStoreApiResponse(upstream);
}

function proxyStoreApiResponse(upstream: Response) {
  const headers = new Headers();
  for (const name of ["cache-control", "content-type", "retry-after", "www-authenticate", "idempotency-replayed"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
