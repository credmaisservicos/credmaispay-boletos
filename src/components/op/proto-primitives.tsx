import type { ReactNode } from "react";

export function ProtoHead({ title, lede, actions, eyebrow }: { title: string; lede: string; actions?: ReactNode; eyebrow?: ReactNode }) {
  return <header className="screen-head"><div className="titles">{eyebrow && <p className="small muted">{eyebrow}</p>}<h1>{title}</h1><p className="lede">{lede}</p></div>{actions && <div className="head-actions">{actions}</div>}</header>;
}

export function ProtoCard({ title, subtitle, actions, children, className = "", id }: { title?: string; subtitle?: string; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return <section id={id} className={`card${className ? ` ${className}` : ""}`}>{(title || subtitle || actions) && <div className="toolbar"><div>{title && <h2 className="section-title">{title}</h2>}{subtitle && <p className="section-sub">{subtitle}</p>}</div>{actions && <div className="row-actions">{actions}</div>}</div>}{children}</section>;
}

export function ProtoMetric({ label, value, note, tone }: { label: string; value: ReactNode; note: string; tone?: "attn" }) {
  return <div className={`metric${tone === "attn" ? " attn" : ""}`}><div className="m-label">{label}</div><div className="m-value">{value}</div><div className="m-note">{note}</div></div>;
}

export function ProtoTable({ children }: { children: ReactNode }) {
  return <div className="card"><div className="table-wrap"><table className="tbl">{children}</table></div></div>;
}

export function ProtoEmpty({ title, description }: { title: string; description: string }) {
  return <div className="empty-state"><div className="empty-title">{title}</div><div className="empty-sub">{description}</div></div>;
}
