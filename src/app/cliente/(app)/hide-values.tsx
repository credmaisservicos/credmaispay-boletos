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
  return <button type="button" className="capp-link-button" onClick={toggle} aria-pressed={hidden} aria-label={hidden ? "Mostrar valores" : "Ocultar valores"}>{hidden ? <EyeOff size={18} /> : <Eye size={18} />}</button>;
}
