"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const CHOICES: Record<string, string> = { a: "approved", x: "rejected", i: "needs_information" };

/**
 * Keyboard shortcuts of the sequential analysis: they only pick an option and move the focus.
 * Nothing is ever submitted by a key; the analyst still reviews and clicks to decide.
 */
export function AnalysisShortcuts({ nextHref }: { nextHref: string | null }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable))) return;
      const key = event.key.toLowerCase();
      const choice = CHOICES[key];
      if (choice) {
        const radio = document.querySelector<HTMLInputElement>(`.decision-form input[name="action"][value="${choice}"]`);
        if (!radio) return;
        event.preventDefault();
        radio.click();
        requestAnimationFrame(() => document.querySelector<HTMLElement>("#decision-reason")?.focus());
      } else if (key === "n" && nextHref) {
        event.preventDefault();
        router.push(nextHref);
      } else if (key === "d") {
        const tab = document.querySelector<HTMLButtonElement>(".doc-viewer-tabs button[aria-selected='true']") ?? document.querySelector<HTMLButtonElement>(".doc-viewer-tabs button");
        if (!tab) return;
        event.preventDefault();
        tab.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nextHref, router]);
  return <p className="shortcut-hint" aria-label="Atalhos de teclado">Atalhos: <kbd>a</kbd> aprovar · <kbd>x</kbd> recusar · <kbd>i</kbd> pedir informação · <kbd>d</kbd> documentos · <kbd>n</kbd> próxima. Nenhum atalho envia a decisão.</p>;
}
