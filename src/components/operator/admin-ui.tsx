import type { ReactNode } from "react";
import Link from "next/link";

export function AdminScreen({ children, width = "wide" }: { children: ReactNode; width?: "wide" | "readable" }) {
  return <div className={`a2-screen${width === "readable" ? " is-readable" : ""}`}>{children}</div>;
}

export function AdminHeading({ title, description, eyebrow, actions }: { title: string; description?: string; eyebrow?: string; actions?: ReactNode }) {
  return <header className="a2-heading">
    <div className="a2-heading-copy">{eyebrow && <p className="a2-eyebrow">{eyebrow}</p>}<h1>{title}</h1>{description && <p className="a2-description">{description}</p>}</div>
    {actions && <div className="a2-heading-actions">{actions}</div>}
  </header>;
}

export function AdminPanel({ title, description, actions, children, className = "" }: { title?: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`a2-panel${className ? ` ${className}` : ""}`}>
    {(title || description || actions) && <header className="a2-panel-heading"><div>{title && <h2>{title}</h2>}{description && <p>{description}</p>}</div>{actions && <div className="a2-panel-actions">{actions}</div>}</header>}
    {children}
  </section>;
}

export function AdminMetrics({ children }: { children: ReactNode }) {
  return <div className="a2-metrics">{children}</div>;
}

export function AdminMetric({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: string; icon?: ReactNode }) {
  return <article className="a2-metric"><div><span>{label}</span>{icon}</div><strong>{value}</strong>{hint && <small>{hint}</small>}</article>;
}

export function AdminBadge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "info" | "success" | "warning" | "danger" }) {
  return <span className={`a2-badge is-${tone}`}>{children}</span>;
}

export function AdminEmpty({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <div className="a2-empty"><strong>{title}</strong>{description && <p>{description}</p>}{action}</div>;
}

export function AdminTable({ children, label }: { children: ReactNode; label: string }) {
  return <div className="a2-table-frame"><table className="a2-table"><caption className="screen-reader-only">{label}</caption>{children}</table></div>;
}

export function AdminAlert({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warning" | "danger" | "success" }) {
  return <div className={`a2-alert is-${tone}`} role={tone === "danger" ? "alert" : "status"}>{children}</div>;
}

export function AdminPagination({ page, count, pageSize, href, label }: { page: number; count: number; pageSize: number; href: (page: number) => string; label: string }) {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  if (pages < 2) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, count);
  return <nav className="a2-pagination" aria-label={label}>
    <span>{first}–{last} de {count}</span>
    <div><Link href={href(Math.max(1, page - 1))} aria-disabled={page === 1 || undefined} tabIndex={page === 1 ? -1 : undefined}>Anterior</Link><strong>Página {page} de {pages}</strong><Link href={href(Math.min(pages, page + 1))} aria-disabled={page === pages || undefined} tabIndex={page === pages ? -1 : undefined}>Próxima</Link></div>
  </nav>;
}
