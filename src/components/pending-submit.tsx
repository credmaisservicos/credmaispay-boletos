"use client";

import { useFormStatus } from "react-dom";
import type { ComponentProps } from "react";

export function PendingSubmit({ children, pendingLabel = "Salvando…", disabled, ...props }: ComponentProps<"button"> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return <button {...props} type="submit" disabled={pending || disabled} aria-busy={pending} aria-label={pending && props["aria-label"] ? pendingLabel : props["aria-label"]}>{pending ? pendingLabel : children}</button>;
}
