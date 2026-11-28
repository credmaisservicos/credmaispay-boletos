"use client";

import { createContext, use, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { readOfflineCodeMarker } from "@/lib/customer/offline-code";

/** Last payment code copied in the customer app, shown by the offline page (this device only). */
export const LAST_CODE_KEY = "cmp-last-code";
const OfflineCodeMarker = createContext<string | undefined>(undefined);

export function OfflineCodeScope({ marker, children }: { marker?: string; children: ReactNode }) {
  return <OfflineCodeMarker value={marker}>{children}</OfflineCodeMarker>;
}

/**
 * Copies a value. A blocked clipboard shows a notice and the value in a read-only field to copy by hand.
 * With `remember`, the copied value and this label are kept on the device for the offline page.
 */
export function CopyButton({ value, label = "Copiar", className = "button-secondary", remember }: { value: string; label?: string; className?: string; remember?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const marker = use(OfflineCodeMarker);
  return <>
    <button type="button" className={className} onClick={async () => {
      try {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        // Clipboard blocked: the value stays selectable in the field below.
        setFailed(true);
      }
      if (remember && marker && marker === readOfflineCodeMarker(document.cookie)) {
        try { window.localStorage.setItem(LAST_CODE_KEY, JSON.stringify({ value, marker, label: remember, at: new Date().toISOString() })); } catch { /* storage blocked */ }
      }
    }}>
      {copied ? <Check size={14} /> : <Copy size={14} />} <span aria-live="polite">{copied ? "Copiado" : label}</span>
    </button>
    {failed && <label className="copy-fallback" role="alert">Não foi possível copiar automaticamente. Toque no texto, selecione tudo e copie:
      <textarea readOnly value={value} rows={3} onFocus={(event) => event.currentTarget.select()} />
    </label>}
  </>;
}
