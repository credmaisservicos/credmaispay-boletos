"use client";

import { useEffect } from "react";

export function QueueKeyboardControls() {
  useEffect(() => {
    const rowLinks = () => Array.from(document.querySelectorAll<HTMLTableRowElement>('tr[data-open="ficha"]'))
      .map((row) => row.querySelector<HTMLAnchorElement>("td:nth-child(2) a"))
      .filter((link): link is HTMLAnchorElement => Boolean(link));
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const key = event.key.toLowerCase();
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
      if (target?.closest('dialog[open], [role="dialog"], [aria-modal="true"]') || document.activeElement?.closest('dialog[open], [role="dialog"], [aria-modal="true"]')) return;
      if (["j", "k"].includes(key) && !(event.altKey && event.shiftKey)) return;
      if (event.ctrlKey || event.metaKey || (target && event.altKey && !event.shiftKey)) return;
      const links = rowLinks();
      if (!links.length || !["j", "k", "enter"].includes(key)) return;
      const current = document.activeElement as HTMLElement | null;
      const currentIndex = links.findIndex((link) => link.closest("tr") === current?.closest("tr"));
      if (key === "enter") {
        if (currentIndex >= 0) { event.preventDefault(); links[currentIndex].click(); }
        return;
      }
      const next = key === "j" ? Math.min(links.length - 1, currentIndex + 1) : Math.max(0, currentIndex < 0 ? links.length - 1 : currentIndex - 1);
      event.preventDefault();
      links[next].focus();
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || target.closest("a,button,input,select,summary")) return;
      const row = target.closest<HTMLTableRowElement>('tr[data-open="ficha"]');
      row?.querySelector<HTMLAnchorElement>("td:nth-child(2) a")?.click();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onClick);
    return () => { document.removeEventListener("keydown", onKeyDown); document.removeEventListener("click", onClick); };
  }, []);
  return null;
}
