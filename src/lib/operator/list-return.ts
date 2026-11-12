/**
 * Query of a list page sent back by a form, so an action returns to the same search, store, filter and
 * page. Only known keys with short, plain values pass; anything else is dropped (the value comes from the browser).
 */
const KEYS = ["filtro", "q", "ref", "loja", "pagina", "pedido"] as const;

export function listReturnQuery(form: FormData, field = "voltar") {
  const raw = form.get(field);
  if (typeof raw !== "string" || raw.length > 400) return "";
  const source = new URLSearchParams(raw.startsWith("?") ? raw.slice(1) : raw);
  const kept = new URLSearchParams();
  for (const key of KEYS) {
    const value = source.get(key)?.trim();
    if (value && value.length <= 100 && /^[\p{L}\p{N} @._-]+$/u.test(value)) kept.set(key, value);
  }
  return kept.toString();
}
