import type { ReactNode } from "react";

/** Shared v2 presentation primitives for the operator settings screens. */
export function SettingsScreenHead({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: ReactNode }) {
  return <header className="screen-head">
    <div className="titles">{eyebrow && <p className="small muted">{eyebrow}</p>}<h1>{title}</h1>{description && <p className="lede">{description}</p>}</div>
    {actions && <div className="head-actions">{actions}</div>}
  </header>;
}

export function SettingsCard({ title, description, actions, children, className = "" }: { title?: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`card${className ? ` ${className}` : ""}`}>
    {(title || description || actions) && <div className="toolbar"><div>{title && <h2 className="section-title">{title}</h2>}{description && <p className="section-sub">{description}</p>}</div>{actions && <div className="row-actions">{actions}</div>}</div>}
    {children}
  </section>;
}
