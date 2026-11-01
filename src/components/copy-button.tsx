"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export function CopyButton({ value, label = "Copiar", className = "button-secondary" }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" className={className} onClick={async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* Clipboard blocked: the code stays selectable in the field. */ }
  }}>
    {copied ? <Check size={14} /> : <Copy size={14} />} <span aria-live="polite">{copied ? "Copiado" : label}</span>
  </button>;
}
