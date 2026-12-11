import type { ReactNode } from "react";

// Adapted from Chronicle v3, kit/ui-patterns/page-header.tsx (ShadcnStore, MIT).
export function PageHeader({ title, description, lead, actions }: {
  title: ReactNode;
  description?: ReactNode;
  lead?: ReactNode;
  actions?: ReactNode;
}) {
  return <header className="chronicle-page-header">
    <div>
      {lead}
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {actions && <div className="chronicle-header-actions">{actions}</div>}
  </header>;
}

export function SettingsHeading({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return <header className="settings-heading">
    <div><h2>{title}</h2><p>{description}</p></div>
    {actions && <div className="chronicle-header-actions">{actions}</div>}
  </header>;
}
