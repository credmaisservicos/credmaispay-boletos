import Link from "next/link";

export function positivePage(value?: string) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1000000) : 1;
}

export function ListPagination({ page, count, pageSize, href, label = "Páginas de resultados", olderLabel = "Próxima", newerLabel = "Anterior" }: {
  page: number; count: number; pageSize: number; href: (page: number) => string;
  label?: string; olderLabel?: string; newerLabel?: string;
}) {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  if (pages === 1 && page === 1) return null;
  return <nav className="audit-pager" aria-label={label}>
    <div>{page > 1 && <Link className="button-secondary" href={href(page - 1)}>{newerLabel}</Link>}</div>
    <span>Página {page}{page <= pages ? ` de ${pages}` : ""} · {count} registro(s)</span>
    <div>{page < pages ? <Link className="button-secondary" href={href(page + 1)}>{olderLabel}</Link> : page > pages ? <Link className="button-secondary" href={href(1)}>Primeira página</Link> : null}</div>
  </nav>;
}
