"use client";

import { useFormStatus } from "react-dom";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

export function AdminSubmit({ children, pendingLabel = "Salvando…", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode; pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return <button {...props} type="submit" className={`a2-button${className ? ` ${className}` : ""}`} disabled={pending || props.disabled} aria-busy={pending}>
    {pending ? <><LoaderCircle size={15} className="a2-spin" aria-hidden="true" />{pendingLabel}</> : children}
  </button>;
}
