"use client";

import { useFormStatus } from "react-dom";
import type { ComponentProps } from "react";

export function PendingSubmit({ children, pendingLabel = "Salvando…", disabled, ...props }: ComponentProps<"button"> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return <button {...props} type="submit" disabled={pending || disabled} aria-busy={pending}>{pending ? pendingLabel : children}</button>;
}
