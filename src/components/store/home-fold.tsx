"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function StoreHomeFold({ preference, id, className = "bento-fold", forceOpen = false, children }: {
  preference: string;
  id?: string;
  className?: string;
  forceOpen?: boolean;
  children: ReactNode;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!details.current || forceOpen) return;
    try { details.current.open = localStorage.getItem(preference) === "1"; } catch { /* Storage may be disabled. */ }
  }, [preference, forceOpen]);
  return <details id={id} className={className} ref={details} open={forceOpen || undefined} onToggle={(event) => {
    if (forceOpen) return;
    try { localStorage.setItem(preference, event.currentTarget.open ? "1" : "0"); } catch { /* The current card still opens. */ }
  }}>{children}</details>;
}
