import type { ReactNode } from "react";

export function Field({ htmlFor, label, wide, children }: { htmlFor: string; label: ReactNode; wide?: boolean; children: ReactNode }) {
  return <div className={wide ? "form-field form-field-wide" : "form-field"}>
    <label htmlFor={htmlFor}>{label}</label>
    {children}
  </div>;
}
