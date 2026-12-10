import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/**
 * Adapted from shadcnstore/shadcn-dashboard-landing-template:
 * features/overview/overview-page.tsx and kit/widgets/widget.tsx.
 * Copyright (c) 2025-2026 ShadcnStore. See licenses/SHADCNSTORE-CHRONICLE-MIT.txt.
 */
export function DashboardWidget({ children, className = "", ariaLabel, labelledBy }: { children: ReactNode; className?: string; ariaLabel?: string; labelledBy?: string }) {
  return <section className={`ob-card store-dashboard-widget ${className}`} aria-label={ariaLabel} aria-labelledby={labelledBy}>{children}</section>;
}

export function DashboardWidgetHeader({ title, icon: Icon, action }: { title: ReactNode; icon?: LucideIcon; action?: ReactNode }) {
  return <header className="store-dashboard-widget-header">
    <h2>{Icon && <Icon size={16} aria-hidden="true" />}{title}</h2>
    {action && <div className="store-dashboard-widget-action">{action}</div>}
  </header>;
}

export function DashboardWidgetValue({ value, caption, size = "lg" }: { value: ReactNode; caption?: ReactNode; size?: "md" | "lg" | "xl" }) {
  return <div className="store-dashboard-widget-value">
    <strong data-size={size}>{value}</strong>
    {caption && <small>{caption}</small>}
  </div>;
}
