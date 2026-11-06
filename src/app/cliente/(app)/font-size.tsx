"use client";

import { useEffect, useState } from "react";

const YEAR = 60 * 60 * 24 * 365;

const apply = (large: boolean) => {
  const shell = document.querySelector<HTMLElement>(".capp");
  if (large) { document.documentElement.dataset.font = "large"; if (shell) shell.dataset.font = "large"; }
  else { delete document.documentElement.dataset.font; if (shell) delete shell.dataset.font; }
};

/** A+ / A: larger text in the customer app. Remembered in a cookie (read by the server before the first paint). */
export function FontSize({ initial }: { initial: boolean }) {
  const [large, setLarge] = useState(initial);
  useEffect(() => {
    // Older versions kept the choice only in localStorage: move it to the cookie once.
    let saved: string | null = null;
    try { saved = window.localStorage.getItem("cmp-font"); } catch { /* storage blocked */ }
    if (saved !== "large" || initial) return;
    document.cookie = `cmp-font=large; path=/cliente; max-age=${YEAR}; samesite=lax`;
    apply(true);
    const timer = window.setTimeout(() => setLarge(true), 0);
    return () => window.clearTimeout(timer);
  }, [initial]);
  const toggle = () => {
    const next = !large;
    setLarge(next);
    apply(next);
    document.cookie = `cmp-font=${next ? "large" : "normal"}; path=/cliente; max-age=${YEAR}; samesite=lax`;
    try { window.localStorage.setItem("cmp-font", next ? "large" : "normal"); } catch { /* storage blocked */ }
  };
  return <>
    <button type="button" className="capp-link-button" onClick={toggle} aria-pressed={large} aria-label={large ? "Usar tamanho de texto normal" : "Aumentar o texto"}><strong aria-hidden>{large ? "A" : "A+"}</strong></button>
    <span className="sr-only" role="status">{large ? "Texto ampliado." : "Texto em tamanho normal."}</span>
  </>;
}
