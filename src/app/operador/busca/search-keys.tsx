"use client";

import { useEffect } from "react";

/**
 * Keyboard for the results page: "/" focuses the field, the arrows walk through the results
 * (from the field and between results), Esc leaves the field. Enter opens the focused result as a normal link.
 */
export function SearchKeys() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const input = document.getElementById("search-page");
      const typing = Boolean(target?.closest("input, textarea, select, [contenteditable]"));
      if (event.key === "/" && !typing) { event.preventDefault(); input?.focus(); return; }
      if (event.key === "Escape" && target === input) { (input as HTMLInputElement).blur(); return; }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      if (typing && target !== input) return;
      const hits = [...document.querySelectorAll<HTMLAnchorElement>("a[data-search-hit]")];
      if (!hits.length) return;
      event.preventDefault();
      const index = hits.indexOf(document.activeElement as HTMLAnchorElement);
      const next = event.key === "ArrowDown" ? Math.min(hits.length - 1, index + 1) : index <= 0 ? -1 : index - 1;
      if (next < 0) { input?.focus(); return; }
      hits[next].focus();
      hits[next].scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
