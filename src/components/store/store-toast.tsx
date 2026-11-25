"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, X } from "lucide-react";

/**
 * Success notice of the store pages (the "?salvo=1" kind): a toast that closes by itself after 4s or on demand.
 * The live region is rendered empty first and filled after hydration, so screen readers announce the message.
 * Errors stay as inline alerts on the page.
 */
export function StoreToast({ message, focusTargetId }: { message?: string | null; focusTargetId?: string }) {
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (!message) return;
    const show = window.setTimeout(() => {
      setShown(message);
      if (focusTargetId) document.getElementById(focusTargetId)?.focus();
    }, 50);
    const hide = window.setTimeout(() => setShown(null), 4050);
    return () => { window.clearTimeout(show); window.clearTimeout(hide); };
  }, [message, focusTargetId]);
  return <div className="store-toast-region" role="status" aria-live="polite">
    {shown && <div className="store-toast"><CheckCircle2 size={18} aria-hidden /><span>{shown}</span><button type="button" aria-label="Fechar aviso" onClick={() => setShown(null)}><X size={16} aria-hidden /></button></div>}
  </div>;
}
