import type { ComponentProps, ReactNode } from "react";

// Adapted from OrbynAdmin page-header.tsx and ui/card.tsx (MIT).
// Source revision and license: docs/design/orbyn/README.md.
const classes = (...values: (string | undefined)[]) => values.filter(Boolean).join(" ");

export function OrbynPageHeader({ title, description, eyebrow, children, className }: {
  title: ReactNode; description?: ReactNode; eyebrow?: ReactNode; children?: ReactNode; className?: string;
}) {
  return <header className={classes("ob-page-header", className)}>
    <div>{eyebrow && <span className="ob-eyebrow">{eyebrow}</span>}<h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="ob-page-actions">{children}</div>}
  </header>;
}

export function OrbynCard({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card" className={classes("ob-card", className)} {...props} />;
}
export function OrbynCardHeader({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card-header" className={classes("ob-card-header", className)} {...props} />;
}
export function OrbynCardTitle({ className, ...props }: ComponentProps<"h2">) {
  return <h2 data-slot="card-title" className={classes("ob-card-title", className)} {...props} />;
}
export function OrbynCardDescription({ className, ...props }: ComponentProps<"p">) {
  return <p data-slot="card-description" className={classes("ob-card-description", className)} {...props} />;
}
export function OrbynCardContent({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card-content" className={classes("ob-card-content", className)} {...props} />;
}
export function OrbynCardFooter({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card-footer" className={classes("ob-card-footer", className)} {...props} />;
}
