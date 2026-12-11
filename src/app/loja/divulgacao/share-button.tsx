"use client";

import { useSyncExternalStore } from "react";
import { Share2 } from "lucide-react";

/** Opens the phone's share sheet; hidden where the browser has none (the copy and WhatsApp buttons remain). */
export function ShareLinkButton({ title, text, url }: { title: string; text: string; url: string }) {
  const supported = useSyncExternalStore(() => () => {}, () => typeof navigator.share === "function", () => false);
  if (!supported) return null;
  return <button type="button" className="chronicle-button" onClick={() => { navigator.share({ title, text, url }).catch(() => {}); }}><Share2 size={14} aria-hidden /> Mais opções de envio</button>;
}
