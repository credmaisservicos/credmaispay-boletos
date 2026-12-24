import type { ReactNode } from "react";
import Link from "next/link";

export function AdminScreen({ children, width = "wide" }: { children: ReactNode; width?: "wide" | "readable" }) {
  return <div className={`a2-screen${width === "readable" ? " is-readable" : ""}`}>{children}</div>;
}

export function AdminHeading({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="a2-heading">
      <div className="a2-heading-copy">
        {eyebrow && <p className="a2-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="a2-description">{description}</p>}
      </div>
      {actions && <div className="a2-heading-actions">{actions}</div>}
    </header>
  );
}

export function AdminPanel({
  title,
  description,
  actions,
  children,
  className = "",
  id,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`a2-panel${className ? ` ${className}` : ""}`}>
      {(title || description || actions) && (
        <header className="a2-panel-heading">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {actions && <div className="a2-panel-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function AdminMetrics({ children }: { children: ReactNode }) {
  return <div className="a2-metrics">{children}</div>;
}

export function AdminMetric({
  label,
  value,
  hint,
  icon,
  tone,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: "attn" | "risk";
}) {
  return (
    <article className={`a2-metric${tone ? ` is-${tone}` : ""}`}>
      <div>
        <span>{label}</span>
        {icon}
      </div>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </article>
  );
}

export function AdminBadge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "info" | "success" | "warning" | "danger";
}) {
  return <span className={`a2-badge is-${tone}`}>{children}</span>;
}

export function AdminEmpty({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="a2-empty">
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}

/** Filter and action strip at the top of a panel (search, tabs, buttons). */
export function AdminBar({ children }: { children: ReactNode }) {
  return <div className="a2-bar">{children}</div>;
}

/** `scroll` keeps long lists inside the panel with the header row fixed. */
export function AdminTable({ children, label, scroll = false }: { children: ReactNode; label: string; scroll?: boolean }) {
  return (
    <div className={`a2-table-frame${scroll ? " is-scroll" : ""}`}>
      <table className="a2-table">
        <caption className="screen-reader-only">{label}</caption>
        {children}
      </table>
    </div>
  );
}

export function AdminAlert({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warning" | "danger" | "success" }) {
  return (
    <div className={`a2-alert is-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      {children}
    </div>
  );
}

export function AdminPagination({
  page,
  count,
  pageSize,
  href,
  label,
}: {
  page: number;
  count: number;
  pageSize: number;
  href: (page: number) => string;
  label: string;
}) {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  if (pages < 2) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, count);
  return (
    <nav className="a2-pagination" aria-label={label}>
      <span>
        {first}–{last} de {count}
      </span>
      <div>
        <Link href={href(Math.max(1, page - 1))} aria-disabled={page === 1 || undefined} tabIndex={page === 1 ? -1 : undefined}>
          Anterior
        </Link>
        <strong>
          Página {page} de {pages}
        </strong>
        <Link href={href(Math.min(pages, page + 1))} aria-disabled={page === pages || undefined} tabIndex={page === pages ? -1 : undefined}>
          Próxima
        </Link>
      </div>
    </nav>
  );
}

/**
 * ERP action band: the screen title and what it shows on the left, icon commands on the right.
 * It replaces AdminHeading on ERP screens and keeps the page h1.
 */
export function AdminToolbar({
  title,
  subtitle,
  eyebrow,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  eyebrow?: string;
  children?: ReactNode;
}) {
  return (
    <header className="a2-toolbar">
      <div className="a2-toolbar-title">
        {eyebrow && <small>{eyebrow}</small>}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && (
        <div className="a2-toolbar-tools" role="toolbar" aria-label={`Ações: ${title}`}>
          {children}
        </div>
      )}
    </header>
  );
}

/** One command of the action band: a link, a download or (with `form`) the submit button of a form elsewhere on the page. */
export function AdminTool({
  icon,
  label,
  href,
  form,
  primary = false,
  disabled = false,
  download = false,
}: {
  icon: ReactNode;
  label: string;
  href?: string;
  form?: string;
  primary?: boolean;
  disabled?: boolean;
  download?: boolean;
}) {
  const className = `a2-tool${primary ? " is-primary" : ""}`;
  const body = (
    <>
      {icon}
      <span>{label}</span>
    </>
  );
  if (disabled)
    return (
      <span className={`${className} is-disabled`} aria-disabled="true">
        {body}
      </span>
    );
  if (form)
    return (
      <button type="submit" form={form} className={className}>
        {body}
      </button>
    );
  if (href && download)
    return (
      <a className={className} href={href}>
        {body}
      </a>
    );
  return href ? (
    <Link className={className} href={href}>
      {body}
    </Link>
  ) : null;
}

export function AdminToolSeparator() {
  return <span className="a2-tool-separator" aria-hidden="true" />;
}

/** ERP work area: filter column, main grid and an optional detail column. */
export function AdminWorkspace({ filters, aside, children }: { filters?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className={`a2-workspace${filters ? " has-filters" : ""}${aside ? " has-aside" : ""}`}>
      {filters && (
        <aside className="a2-workspace-filters" aria-label="Filtros">
          {filters}
        </aside>
      )}
      <div className="a2-workspace-main">{children}</div>
      {aside && (
        <aside className="a2-workspace-aside" aria-label="Detalhes">
          {aside}
        </aside>
      )}
    </div>
  );
}
