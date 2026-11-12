"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** Copies a request protocol and confirms with a short animated "Copiado" (nothing is stored on the device). */
export function CopyProtocol({ value, className = "ob-chip", label = "Copiar protocolo" }: { value: string; className?: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return <button type="button" className={`lv-copy ${className}${state === "copied" ? " is-copied" : ""}`} aria-label={`${label} ${value}`} onClick={async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      // Clipboard blocked: the protocol stays on screen to copy by hand.
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 2000);
  }}>
    {state === "copied" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
    <span aria-live="polite">{state === "copied" ? <span className="lv-copied">Copiado</span> : state === "failed" ? "Selecione e copie" : label}</span>
  </button>;
}
