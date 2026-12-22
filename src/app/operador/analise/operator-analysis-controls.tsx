"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { touchApplicationView } from "@/app/actions/credit-queue";

const CHOICES: Record<string, string> = { a: "approved", i: "needs_information", r: "rejected" };

export function OperatorAnalysisControls({ nextHref, queueReturn, canDecide, showButtons = true }: { nextHref: string | null; queueReturn: string; canDecide: boolean; showButtons?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key === "escape") { event.preventDefault(); router.push(queueReturn); return; }
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable))) return;
      if (canDecide && CHOICES[key]) {
        const radio = document.querySelector<HTMLInputElement>(`.a2-decision-options input[name="action"][value="${CHOICES[key]}"]`);
        if (radio) { radio.click(); event.preventDefault(); requestAnimationFrame(() => document.querySelector<HTMLElement>(".a2-decision-form textarea[name=reason]")?.focus()); }
      } else if (key === "n" && nextHref) { if (document.querySelector(".a2-decision-toast")) { event.preventDefault(); return; } event.preventDefault(); router.push(nextHref); }
      else if (key === "d") { const picker = document.querySelector<HTMLSelectElement>(".a2-doc-select select"); if (picker) { event.preventDefault(); picker.focus(); } }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canDecide, nextHref, queueReturn, router]);
  return canDecide && showButtons ? <div className="a2-analysis-shortcuts" role="group" aria-label="Escolha de decisão">
    {[['A', 'Aprovar', 'approved'], ['I', 'Pedir ajuste', 'needs_information'], ['R', 'Recusar', 'rejected']].map(([key, label, value]) => <button key={key} className="a2-button is-secondary" type="button" onClick={() => { const radio = document.querySelector<HTMLInputElement>(`.a2-decision-options input[value="${value}"]`); radio?.click(); document.querySelector<HTMLElement>(".a2-decision-form textarea[name=reason]")?.focus(); }}><kbd>{key}</kbd>{label}</button>)}
  </div> : null;
}

export function OperatorViewHeartbeat({ applicationId }: { applicationId: string }) {
  useEffect(() => {
    const beat = () => { if (document.visibilityState === "visible") void touchApplicationView(applicationId).catch(() => undefined); };
    beat();
    const timer = setInterval(beat, 60_000);
    return () => clearInterval(timer);
  }, [applicationId]);
  return null;
}
