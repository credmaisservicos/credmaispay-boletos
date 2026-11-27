import "server-only";
import type { authorizeStoreApi } from "@/lib/store/api-auth";
import { apiProblems } from "@/lib/store/api-contract";

export function apiProblem(code: keyof typeof apiProblems, headers?: Record<string, string>) {
  const { status, title } = apiProblems[code];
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
