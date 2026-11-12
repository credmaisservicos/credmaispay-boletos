import type { ReactNode } from "react";

/**
 * "O que é isto?" next to a money number: a native disclosure, so it opens by tap, click, Enter or Space
 * without script, and screen readers announce it as a button with its expanded state.
 */
export function MoneyHint({ term, children }: { term: string; children: ReactNode }) {
  return <details className="st-hint">
    <summary aria-label={`O que é isto? ${term}`} title="O que é isto?">?</summary>
    <p>{children}</p>
  </details>;
}
