import Link from "next/link";
import { X } from "lucide-react";

export function StoreActiveFilters({ items, clearHref }: { items: { label: string; href: string }[]; clearHref: string }) {
  if (!items.length) return null;
  return <nav className="store-active-filters" aria-label="Filtros aplicados">
    {items.map((item) => <Link key={item.label} href={item.href} className="button-secondary" aria-label={`Remover filtro: ${item.label}`}>{item.label}<X size={14} aria-hidden /></Link>)}
    <Link href={clearHref} className="button-secondary">Limpar todos</Link>
  </nav>;
}

export function StoreResultSummary({ page, pageSize = 50, count, total }: { page: number; pageSize?: number; count: number; total: number }) {
  return <p className="store-result-summary" role="status">{count ? `${(page - 1) * pageSize + 1}–${(page - 1) * pageSize + count} de ${total} registros` : "Nenhum registro encontrado"}</p>;
}
