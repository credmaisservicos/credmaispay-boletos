"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { touchApplicationView } from "@/app/actions/credit-queue";

const CHOICES: Record<string, string> = { a: "approved", j: "needs_information", r: "rejected" };
const LABELS: [string, string, string][] = [["a", "approved", "Aprovar"], ["j", "needs_information", "Pedir ajuste"], ["r", "rejected", "Recusar"]];

const choose = (value: string) => {
  const radio = document.querySelector<HTMLInputElement>(`.cd-seg input[name="action"][value="${value}"]`);
  if (!radio) return false;
  radio.click();
  requestAnimationFrame(() => document.querySelector<HTMLElement>("#decision-reason")?.focus());
  return true;
};

/**
 * Keyboard shortcuts of the sequential analysis: A, J and R only pick an option in the decision panel and
 * N goes to the next request. Nothing is ever submitted by a key; the analyst still reviews and clicks.
 * Renders the three choice buttons of the action bar (same effect as the keys).
 */
export function AnalysisShortcuts({ nextHref, canDecide }: { nextHref: string | null; canDecide: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable))) return;
      const key = event.key.toLowerCase();
      if (CHOICES[key]) {
        if (choose(CHOICES[key])) event.preventDefault();
      } else if (key === "n" && nextHref) {
        event.preventDefault();
        router.push(nextHref);
      } else if (key === "d") {
        const tab = document.querySelector<HTMLButtonElement>(".cv-thumbs button[aria-selected='true']") ?? document.querySelector<HTMLButtonElement>(".cv-thumbs button");
        if (!tab) return;
        event.preventDefault();
        tab.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nextHref, router]);
  if (!canDecide) return null;
  return <>{LABELS.map(([key, value, label]) => <button key={key} type="button" className="aw-btn" data-k={key.toUpperCase()} onClick={() => choose(value)}>{label}</button>)}</>;
}

/** Tells the team this request is open here (heartbeat every minute while the tab is visible). */
export function ViewHeartbeat({ applicationId }: { applicationId: string }) {
  useEffect(() => {
    const beat = () => { if (document.visibilityState === "visible") void touchApplicationView(applicationId).catch(() => undefined); };
    beat();
    const timer = setInterval(beat, 60_000);
    return () => clearInterval(timer);
  }, [applicationId]);
  return null;
}
