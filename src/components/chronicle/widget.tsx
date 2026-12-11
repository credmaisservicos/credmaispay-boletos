import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

// Adapted from Chronicle v3, kit/widgets/widget.tsx (ShadcnStore, MIT).
export function Widget({ children, className, ...label }: {
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  return <section className={["chronicle-widget", className].filter(Boolean).join(" ")} {...label}>{children}</section>;
}

export function WidgetHeader({ title, icon: Icon, action }: {
  title: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  return <header className="chronicle-widget-header">
    <h2>{Icon && <Icon size={16} aria-hidden />}{title}</h2>
    {action && <div className="chronicle-widget-action">{action}</div>}
  </header>;
}

export function WidgetValue({ value, caption }: { value: ReactNode; caption?: ReactNode }) {
  return <div className="chronicle-widget-value">
    <strong>{value}</strong>
    {caption && <span>{caption}</span>}
  </div>;
}
