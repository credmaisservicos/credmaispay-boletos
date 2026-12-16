import type { ReactNode } from "react";

export function OperatorTaskDisclosure({ label, title, description, children }: { label: string; title: string; description?: string; children: ReactNode }) {
  return <details className="otq-disclosure"><summary>{label}</summary><div className="otq-disclosure-content"><h3>{title}</h3>{description && <p>{description}</p>}{children}</div></details>;
}
