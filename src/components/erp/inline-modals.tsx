"use client";

import { useEffect } from "react";
import "./erp-modal.css";

/**
 * Inline action forms (`<details><summary>…</summary><form>…</form></details>`) open as ERP modals:
 * the form floats over a dimmed page with the summary as its title; Esc, a press outside or the close button shut it.
 * Menus, filters and navigation keep opening in place.
 */
export function InlineModals() {
  useEffect(() => {
    let closer: HTMLButtonElement | null = null;
    let backdrop: HTMLDivElement | null = null;
    let current: HTMLDetailsElement | null = null;
    // Ancestors that open their own stacking layer (menus with z-index) are lifted while the modal is open.
    let lifted: [HTMLElement, string][] = [];

    const teardown = () => {
      closer?.remove(); backdrop?.remove(); closer = null; backdrop = null;
      lifted.forEach(([element, value]) => { element.style.zIndex = value; });
      lifted = [];
      current?.classList.remove("erp-inline-modal");
      current = null;
    };
    const close = () => { const open = current; teardown(); if (open?.open) open.open = false; };
    const place = () => {
      const form = current?.querySelector<HTMLElement>(":scope > form");
      if (!form || !closer) return;
      const box = form.getBoundingClientRect();
      closer.style.top = `${box.top + 6}px`;
      closer.style.left = `${box.right - 38}px`;
    };

    const onToggle = (event: Event) => {
      const details = event.target;
      if (!(details instanceof HTMLDetailsElement)) return;
      if (!details.open) { if (details === current) teardown(); return; }
      const form = details.querySelector<HTMLFormElement>(":scope > form");
      if (!form || details.closest(".erp-bar, nav, .a2-workspace-filters, .sl-saved, [data-inline]")) return;
      if (current && current !== details) close();
      current = details;
      details.classList.add("erp-inline-modal");
      form.dataset.title = details.querySelector(":scope > summary")?.textContent?.trim() || "Ação";
      for (let node = details.parentElement; node && node !== document.body; node = node.parentElement) {
        if (getComputedStyle(node).zIndex !== "auto") { lifted.push([node, node.style.zIndex]); node.style.zIndex = "900"; }
      }
      backdrop = document.createElement("div");
      backdrop.className = "erp-inline-backdrop";
      closer = document.createElement("button");
      closer.type = "button";
      closer.className = "erp-inline-close";
      closer.setAttribute("aria-label", "Fechar");
      closer.textContent = "×";
      closer.addEventListener("click", close);
      document.body.append(backdrop, closer);
      requestAnimationFrame(() => { place(); window.setTimeout(place, 300); form.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea, button")?.focus(); });
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && current) { event.preventDefault(); close(); } };
    // A press outside the form closes it (the backdrop does not catch clicks, so the page stays reachable to this check).
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (current && !current.querySelector(":scope > form")?.contains(target) && !closer?.contains(target)) close();
    };

    document.addEventListener("toggle", onToggle, true);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("toggle", onToggle, true);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("resize", place);
      teardown();
    };
  }, []);
  return null;
}
