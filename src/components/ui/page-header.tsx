import type { ReactNode } from "react";

export function PageHeader({ title, lead, description, actions, className }: {
  title: ReactNode;
  lead?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return <header className={className ? `ob-hello ${className}` : "ob-hello"}>
    <div>{lead}<h1>{title}</h1>{description && <p>{description}</p>}</div>
    {actions && <div className="ob-acts">{actions}</div>}
  </header>;
}
