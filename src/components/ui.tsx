import Link from "next/link";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { APPLICATION_STATUS_LABELS, applicationStatusClass } from "@/lib/ui/labels";

export function Metric({ label, value, note, icon, accent = false, href }: {
  label: string;
  value: ReactNode;
  note?: string;
  icon: ReactNode;
  accent?: boolean;
  href?: string;
}) {
  const body = <>
    <div className="metric-label"><span>{label}</span>{icon}</div>
    <strong className="metric-value">{value}</strong>
    {note && <span className="metric-caption">{note}</span>}
  </>;
  const className = `metric-card ${accent ? "metric-accent" : ""} ${href ? "metric-link" : ""}`;
  return href ? <Link href={href} className={className}>{body}</Link> : <article className={className}>{body}</article>;
}

export function ApplicationStatus({ status }: { status: string }) {
  return <span className={`status-pill ${applicationStatusClass(status)}`}>{APPLICATION_STATUS_LABELS[status] ?? status}</span>;
}

export function FilterChips({ items, active }: {
  items: { key: string; label: string; href: string; count?: number }[];
  active: string;
}) {
  return <nav className="chip-row" aria-label="Filtros">
    {items.map((item) => <Link key={item.key} href={item.href} className="filter-chip" aria-current={item.key === active ? "true" : undefined}>
      {item.label}{item.count !== undefined && <span className="chip-count">{item.count}</span>}
    </Link>)}
  </nav>;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return <p className="panel-error" role="alert">{children}</p>;
}

/** Progress of an application: sent → review → decision → sale. */
export function StatusSteps({ status }: { status: string }) {
  const closed = status === "rejected" || status === "cancelled";
  const done = status === "sale_completed" ? 4 : status === "approved" ? 3 : closed ? 2
    : ["submitted", "in_review", "needs_information"].includes(status) ? 1 : 0;
  const steps = ["Enviada", "Em análise", status === "rejected" ? "Recusada" : status === "cancelled" ? "Cancelada" : "Decisão", "Venda concluída"];
  return <ol className="status-steps" aria-label="Andamento da solicitação">
    {steps.map((label, index) => {
      const state = closed && index === 2 ? "failed" : index < done ? "done" : index === done && !closed ? "current" : "todo";
      return <li key={label} className={`is-${state}`} aria-current={state === "current" ? "step" : undefined}>
        <span className="step-dot">{state === "done" ? <Check size={11} /> : index + 1}</span>{label}
      </li>;
    })}
  </ol>;
}
