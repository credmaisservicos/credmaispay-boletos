"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

const YEAR = 60 * 60 * 24 * 365;

/** Discreet mode: blurs amounts on the screen. Remembered in a cookie (read by the server before the first paint). */
export function HideValues({ initial }: { initial: boolean }) {
  const [hidden, setHidden] = useState(initial);
  useEffect(() => {
    // Older versions kept the choice only in localStorage: move it to the cookie once.
    let saved: string | null = null;
    try { saved = window.localStorage.getItem("cmp-hide-values"); } catch { /* storage blocked */ }
    if (saved !== "1" || initial) return;
    document.cookie = `cmp-hide-values=1; path=/cliente; max-age=${YEAR}; samesite=lax`;
    document.querySelector(".capp")?.classList.add("hide-values");
    const timer = window.setTimeout(() => setHidden(true), 0);
    return () => window.clearTimeout(timer);
  }, [initial]);
  const toggle = () => {
    const next = !hidden;
    setHidden(next);
    document.querySelector(".capp")?.classList.toggle("hide-values", next);
    document.cookie = `cmp-hide-values=${next ? "1" : "0"}; path=/cliente; max-age=${YEAR}; samesite=lax`;
    try { window.localStorage.setItem("cmp-hide-values", next ? "1" : "0"); } catch { /* storage blocked */ }
  };
  return <>
    <button type="button" className="capp-link-button" onClick={toggle} aria-pressed={hidden} aria-label={hidden ? "Mostrar valores na tela" : "Ocultar valores na tela"} aria-describedby="values-privacy-note">{hidden ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}</button>
    <span id="values-privacy-note" className="sr-only" role="status">{hidden ? "Valores ocultos visualmente. A leitura por tecnologias assistivas continua disponível." : "Valores visíveis na tela."}</span>
  </>;
}
