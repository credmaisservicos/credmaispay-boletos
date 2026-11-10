import Link from "next/link";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { APPLICATION_STATUS_LABELS, STORE_APPLICATION_STATUS_LABELS, applicationStatusClass } from "@/lib/ui/labels";
import { RetryButton } from "@/components/retry-button";
import { Spark } from "@/components/charts";

export function Metric({ label, value, note, icon, accent = false, href, trend }: {
  label: string;
  value: ReactNode;
  note?: string;
  icon: ReactNode;
  accent?: boolean;
  href?: string;
  /** Recent values, oldest first: draws a small trend line beside the number. */
  trend?: number[];
}) {
  const body = <>
    <div className="metric-label"><span>{label}</span>{icon}</div>
    <strong className="metric-value">{value}</strong>
    {trend && <Spark values={trend} />}
    {note && <span className="metric-caption">{note}</span>}
  </>;
  const className = `metric-card ${accent ? "metric-accent" : ""} ${href ? "metric-link" : ""}`;
  return href ? <Link href={href} className={className}>{body}</Link> : <article className={className}>{body}</article>;
}

export function ApplicationStatus({ status, store = false }: { status: string; store?: boolean }) {
  return <span className={`status-pill ${applicationStatusClass(status)}`}>{(store ? STORE_APPLICATION_STATUS_LABELS : APPLICATION_STATUS_LABELS)[status] ?? status}</span>;
}

export function FilterChips({ items, active, label = "Filtros" }: {
  items: { key: string; label: string; href: string; count?: number }[];
  active: string;
  label?: string;
}) {
  return <nav className="chip-row" aria-label={label}>
    {items.map((item) => <Link key={item.key} href={item.href} className="filter-chip" aria-current={item.key === active ? "true" : undefined}>
      {item.label}{item.count !== undefined && <span className="chip-count">{item.count}</span>}
    </Link>)}
  </nav>;
}

/** Report period selector: always the `periodo` URL parameter; keeps the other parameters (search, sort) and resets the page and custom start date. */
export function PeriodFilter({ path, params = {}, options, active }: {
  path: string;
  params?: Record<string, string | undefined>;
  options: readonly { key: string; label: string }[];
  active: string;
}) {
  const kept = Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1]) && !["periodo", "desde", "pagina"].includes(entry[0]));
  return <FilterChips label="Período" active={active} items={options.map((item) => ({ key: item.key, label: item.label, href: `${path}?${new URLSearchParams([...kept, ["periodo", item.key]])}` }))} />;
}

/** `retry` adds a "Tentar de novo" button: use it for failed loads, not for form validation messages. */
export function ErrorNote({ children, retry = false }: { children: ReactNode; retry?: boolean }) {
  return <p className="panel-error" role="alert">{children}{retry && <RetryButton />}</p>;
}

/** Progress of an application: sent → review → decision → sale. */
export function StatusSteps({ status, store = false }: { status: string; store?: boolean }) {
  const closed = status === "rejected" || status === "cancelled";
  const done = status === "sale_completed" ? 4 : status === "approved" ? 3 : closed ? 2
    : ["submitted", "in_review", "needs_information"].includes(status) ? 1 : 0;
  // Store panel: the step that waits for the store says so.
  const storeTurn = store && status === "needs_information";
  const steps = ["Enviada", storeTurn ? "Falta documento: sua vez" : "Em análise", status === "rejected" ? "Recusada" : status === "cancelled" ? "Cancelada" : "Decisão", store && status === "approved" ? "Concluir venda: sua vez" : "Venda concluída"];
  return <ol className="status-steps" aria-label="Andamento da solicitação">
    {steps.map((label, index) => {
      const state = closed && index === 2 ? "failed" : index < done ? "done" : index === done && !closed ? "current" : "todo";
      return <li key={label} className={`is-${state}${storeTurn && index === 1 ? " is-failed" : ""}`} aria-current={state === "current" ? "step" : undefined}>
        <span className="step-dot">{state === "done" ? <Check size={11} /> : index + 1}</span>{label}
      </li>;
    })}
  </ol>;
}
