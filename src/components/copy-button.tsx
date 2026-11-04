"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** Last payment code copied in the customer app, shown by the offline page (this device only). */
export const LAST_CODE_KEY = "cmp-last-code";

/**
 * Copies a value. With `fallback`, a blocked clipboard shows the value in a read-only field to copy by hand.
 * With `remember`, the copied value and this label are kept on the device for the offline page.
 */
export function CopyButton({ value, label = "Copiar", className = "button-secondary", fallback = false, remember }: { value: string; label?: string; className?: string; fallback?: boolean; remember?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  return <>
    <button type="button" className={className} onClick={async () => {
      try {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        // Clipboard blocked: the code stays selectable in the field (or in the fallback below).
        setFailed(true);
      }
      if (remember) {
        try { window.localStorage.setItem(LAST_CODE_KEY, JSON.stringify({ value, label: remember, at: new Date().toISOString() })); } catch { /* storage blocked */ }
      }
    }}>
      {copied ? <Check size={14} /> : <Copy size={14} />} <span aria-live="polite">{copied ? "Copiado" : label}</span>
    </button>
    {fallback && failed && <label className="copy-fallback">Não foi possível copiar. Toque no código, selecione tudo e copie:
      <textarea readOnly value={value} rows={3} onFocus={(event) => event.currentTarget.select()} />
    </label>}
  </>;
}
