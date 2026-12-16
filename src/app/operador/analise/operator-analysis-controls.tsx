"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { touchApplicationView } from "@/app/actions/credit-queue";

const CHOICES: Record<string, string> = { a: "approved", j: "needs_information", r: "rejected" };

export function OperatorAnalysisControls({ nextHref, canDecide }: { nextHref: string | null; canDecide: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable))) return;
      const key = event.key.toLowerCase();
      if (canDecide && CHOICES[key]) {
        const radio = document.querySelector<HTMLInputElement>(`.a2-decision-options input[name="action"][value="${CHOICES[key]}"]`);
        if (radio) { radio.click(); event.preventDefault(); requestAnimationFrame(() => document.querySelector<HTMLElement>(".a2-decision-form textarea[name=reason]")?.focus()); }
      } else if (key === "n" && nextHref) { event.preventDefault(); router.push(nextHref); }
      else if (key === "d") { const tab = document.querySelector<HTMLButtonElement>(".a2-doc-tabs button[aria-selected=true]") ?? document.querySelector<HTMLButtonElement>(".a2-doc-tabs button"); if (tab) { event.preventDefault(); tab.focus(); } }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canDecide, nextHref, router]);
  return canDecide ? <div className="a2-analysis-shortcuts" role="group" aria-label="Escolha de decisão">
    {[["A", "Aprovar", "approved"], ["J", "Pedir ajuste", "needs_information"], ["R", "Recusar", "rejected"]].map(([key, label, value]) => <button key={key} className="a2-button is-secondary" type="button" onClick={() => { const radio = document.querySelector<HTMLInputElement>(`.a2-decision-options input[value="${value}"]`); radio?.click(); document.querySelector<HTMLElement>(".a2-decision-form textarea[name=reason]")?.focus(); }}><kbd>{key}</kbd>{label}</button>)}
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
