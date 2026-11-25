type SearchParams = Record<string, string | string[] | undefined>;

export function operatorHomeHref(role: string | null | undefined, searchParams?: SearchParams) {
  const path = role === "finance" ? "/operador/conciliacao" : role === "admin" ? "/operador/caixa" : "/operador/fila";
  if (!searchParams) return path;

  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (Array.isArray(value)) value.forEach((item) => query.append(key, item));
    else if (value !== undefined) query.append(key, value);
  }
  return query.size ? `${path}?${query}` : path;
}
