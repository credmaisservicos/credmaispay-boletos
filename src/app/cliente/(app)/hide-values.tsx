"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

/** Discreet mode: blurs amounts on the screen (remembered on this device). */
export function HideValues() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let saved = false;
    try { saved = window.localStorage.getItem("cmp-hide-values") === "1"; } catch { /* storage blocked */ }
    document.querySelector(".capp")?.classList.toggle("hide-values", saved);
    const timer = window.setTimeout(() => setHidden(saved), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const toggle = () => {
    const next = !hidden;
    setHidden(next);
    document.querySelector(".capp")?.classList.toggle("hide-values", next);
    try { window.localStorage.setItem("cmp-hide-values", next ? "1" : "0"); } catch { /* storage blocked */ }
  };
  return <button type="button" className="capp-link-button" onClick={toggle} aria-pressed={hidden} aria-label={hidden ? "Mostrar valores" : "Ocultar valores"}>{hidden ? <EyeOff size={18} /> : <Eye size={18} />}</button>;
}
