import "server-only";
import type { authorizeStoreApi } from "@/lib/store/api-auth";

const problems = {
  invalid_key: { status: 401, title: "Chave de API ausente ou inválida" },
  insufficient_scope: { status: 403, title: "A chave não autoriza esta operação" },
  rate_limit: { status: 429, title: "Limite de requisições atingido" },
  api_unavailable: { status: 503, title: "API indisponível" },
  invalid_query: { status: 400, title: "Parâmetros inválidos" },
  product_not_found: { status: 404, title: "Produto não encontrado" },
  resource_not_found: { status: 404, title: "Registro não encontrado" },
} as const;

export function apiProblem(code: keyof typeof problems, headers?: Record<string, string>) {
  const { status, title } = problems[code];
  return Response.json({ type: `urn:credmaispay:api:${code}`, title, status, code }, {
    status, headers: { "Content-Type": "application/problem+json", "Cache-Control": "no-store", ...headers },
  });
}

export function apiAuthProblem(auth: Exclude<Awaited<ReturnType<typeof authorizeStoreApi>>, { kind: "ok" }>) {
  if (auth.kind === "unauthorized") return apiProblem("invalid_key", { "WWW-Authenticate": 'Bearer realm="CredMaisPay API"' });
  if (auth.kind === "forbidden") return apiProblem("insufficient_scope");
  if (auth.kind === "limited") return apiProblem("rate_limit", { "Retry-After": String(auth.retryAfter) });
  return apiProblem("api_unavailable");
}
