"use client";

import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { submitSearch } from "@/app/actions/search";
import { hasPreviewBrowserMarker } from "@/lib/preview/policy.mjs";

export function AdminSearch() {
  const input = useRef<HTMLInputElement>(null);
  const [demo, setDemo] = useState(false);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- preview marker exists only in the browser cookie
  useEffect(() => setDemo(hasPreviewBrowserMarker(document.cookie)), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || target?.closest("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open], [aria-modal=true]")) return;
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return <form {...(demo ? { action: "/operador/busca", method: "get" as const } : { action: submitSearch })} role="search" className="admin-global-search">
    {!demo && <input type="hidden" name="to" value="/operador/busca" />}
    <Search size={16} aria-hidden="true" />
    <label className="screen-reader-only" htmlFor="admin-global-search">Buscar cliente, CPF, protocolo ou loja</label>
    <input ref={input} id="admin-global-search" name="q" type="search" placeholder="Buscar cliente, CPF, protocolo ou loja" minLength={2} maxLength={100} autoComplete="off" />
    <kbd aria-hidden="true">/</kbd>
  </form>;
}
