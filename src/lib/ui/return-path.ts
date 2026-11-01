const PATHS = [/^\/operador\/solicitacoes\/[0-9a-f-]{36}$/i, /^\/operador\/vencidas$/, /^\/operador\/cobrancas$/, /^\/operador\/cobranca-hoje$/];
const KEYS: Record<string, RegExp> = {
  filtro: /^[a-z0-9-]{1,30}$/,
  faixa: /^[a-z0-9-]{1,30}$/,
  loja: /^[0-9a-f-]{36}$/i,
  q: /^[\p{L}\p{N}\p{P}\p{S} ]{1,100}$/u,
};

/**
 * Builds the page to return to after an operator action. Only known operator pages are accepted
 * and only list filters are kept (never result flags or arbitrary parameters), so a form field
 * cannot redirect elsewhere. `flag` is appended as the result banner (e.g. `baixa=1`).
 */
export function operatorReturnTo(requested: string, fallback: string, flag: string) {
  let path = fallback;
  const search = new URLSearchParams();
  try {
    const url = new URL(requested, "http://local");
    if (url.origin === "http://local" && PATHS.some((pattern) => pattern.test(url.pathname))) {
      path = url.pathname;
      for (const [key, pattern] of Object.entries(KEYS)) {
        const value = url.searchParams.get(key);
        if (value && pattern.test(value)) search.set(key, value);
      }
    }
  } catch { /* invalid input: fall back */ }
  const [flagKey, flagValue] = flag.split("=");
  search.set(flagKey, flagValue ?? "1");
  return { path, href: `${path}?${search.toString()}` };
}
