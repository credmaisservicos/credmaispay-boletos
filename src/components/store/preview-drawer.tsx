"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

/**
 * Side preview (bottom sheet on phones) rendered by the server from `?ver=<id>`, so it is linkable and works without JS.
 * With JS: focus goes in and stays inside, Esc closes, and focus returns to the row's "Prévia" link (`data-preview-id`).
 */
export function PreviewDrawer({ id, title, closeHref, children }: { id: string; title: string; closeHref: string; children: ReactNode }) {
  const router = useRouter();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const root = panel.current;
    root?.querySelector<HTMLElement>("[data-preview-close]")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); router.push(closeHref, { scroll: false }); return; }
      if (event.key !== "Tab" || !root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((item) => item.getClientRects().length > 0);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (!root.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // The list stays mounted; give focus back to the row that opened the preview.
      requestAnimationFrame(() => { if (!document.querySelector(".lv-drawer")) document.querySelector<HTMLElement>(`[data-preview-id="${id}"]`)?.focus(); });
    };
  }, [id, closeHref, router]);
  return <>
    <Link className="lv-drawer-backdrop" href={closeHref} scroll={false} aria-hidden="true" tabIndex={-1} />
    <aside ref={panel} className="lv-drawer" role="dialog" aria-modal="true" aria-labelledby="lv-drawer-title">
      <div className="lv-drawer-head"><h2 id="lv-drawer-title">{title}</h2><Link className="ob-chip" href={closeHref} scroll={false} data-preview-close>Fechar <span className="screen-reader-only">prévia</span></Link></div>
      {children}
    </aside>
  </>;
}

/** Clicking anywhere on a row (outside its links and buttons) opens its preview, keeping the scroll position. */
export function PreviewRows({ children }: { children: ReactNode }) {
  const router = useRouter();
  return <div className="lv-preview-rows" onClick={(event) => {
    const target = event.target as HTMLElement;
    if (target.closest("a, button, input, select, textarea, summary, details, label, [role='menu']")) return;
    const href = target.closest<HTMLElement>("tr[data-preview], [data-preview-row][data-preview]")?.dataset.preview;
    if (href) router.push(href, { scroll: false });
  }}>{children}</div>;
}
