"use client";

import { Share2 } from "lucide-react";

/** Shares the boleto (link and digitable line) with the phone's share sheet, e.g. to whoever will pay. */
export function ShareBoleto({ title, line, url }: { title: string; line?: string | null; url?: string | null }) {
  const text = `${title}${line ? `\nLinha digitável: ${line}` : ""}${url ? `\nBoleto: ${url}` : ""}`;
  return <button type="button" className="capp-link-copy" onClick={async () => {
    try {
      if (navigator.share) await navigator.share({ title, text });
      else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    } catch { /* user cancelled */ }
  }}><Share2 size={15} className="inline" /> Compartilhar boleto</button>;
}
