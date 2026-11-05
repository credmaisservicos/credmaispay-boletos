"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";

/** Reloads the current page's data (a failed load can be a passing network or database hiccup). */
export function RetryButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return <button type="button" className="retry-button" disabled={pending} onClick={() => start(() => router.refresh())}>
    <RotateCw size={12} aria-hidden="true" /> {pending ? "Tentando…" : "Tentar de novo"}
  </button>;
}
