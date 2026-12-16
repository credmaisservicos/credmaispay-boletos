import type { ReactNode } from "react";

export function OperatorPreapprovalDisclosure({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return <details className="opa-disclosure"><summary>{label}</summary><div><h3>{title}</h3>{children}</div></details>;
}
