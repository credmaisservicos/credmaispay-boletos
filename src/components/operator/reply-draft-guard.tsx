"use client";

import { useEffect } from "react";

/** The reply box belongs to one request: switching to another request drops what was typed, so ask before that. */
export function ReplyDraftGuard() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.origin !== window.location.origin) return;
      const next = new URL(link.href).searchParams.get("pedido");
      const draft = document.querySelector<HTMLTextAreaElement>("textarea[name=response]");
      if (!draft?.value.trim() || next === new URLSearchParams(window.location.search).get("pedido")) return;
      if (!window.confirm("A resposta escrita para este cliente será descartada. Continuar?")) { event.preventDefault(); event.stopPropagation(); }
    };
    // Capture phase: runs before the router handles the link.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
