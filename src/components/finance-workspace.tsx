import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./finance-workspace.module.css";
import { PageHeader } from "./chronicle/page-header";

export function FinanceHeading({ title, description, backHref, chronicle = false, children }: { title: string; description?: string; backHref?: string; chronicle?: boolean; children?: ReactNode }) {
  const back = backHref && <Link className={styles.back} href={backHref}><ChevronLeft size={16} aria-hidden /> Financeiro</Link>;
  if (chronicle) return <PageHeader title={title} description={description} lead={back} actions={children} />;
  return <header className={styles.heading}>
    <div>
      {back}
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {children && <div className={styles.actions}>{children}</div>}
  </header>;
}

type Metric = { label: string; value: ReactNode; detail?: string; href?: string };

export function FinanceSummary({ label, metrics }: { label: string; metrics: Metric[] }) {
  return <dl className={styles.summary} aria-label={label}>
    {metrics.map((metric) => <div className={styles.metric} key={metric.label}>
      <dt>{metric.label}</dt>
      <dd className={styles.value}>{metric.href ? <Link href={metric.href}>
        <span><span className="sr-only">{metric.label} </span>{metric.value}</span><ChevronRight size={18} aria-hidden />
      </Link> : metric.value}</dd>
      {metric.detail && <dd className={styles.detail}>{metric.detail}</dd>}
    </div>)}
  </dl>;
}

type Tool = { label: string; description: string; href: string };

export function FinanceTools({ title, items }: { title: string; items: Tool[] }) {
  return <section className={`${styles.tools} finance-tools`} aria-label={title}>
    <h2>{title}</h2>
    <ul>{items.map((item) => <li key={item.href}>
      <Link href={item.href}>
        <span><strong>{item.label}</strong><span>{item.description}</span></span>
        <ChevronRight size={18} aria-hidden />
      </Link>
    </li>)}</ul>
  </section>;
}
