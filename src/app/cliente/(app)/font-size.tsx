"use client";

import { useEffect, useState } from "react";

/** A+ / A: larger text in the customer app (remembered on this device). */
export function FontSize() {
  const [large, setLarge] = useState(false);
  useEffect(() => {
    let saved = false;
    try { saved = window.localStorage.getItem("cmp-font") === "large"; } catch { /* storage blocked */ }
    if (saved) document.documentElement.dataset.font = "large";
    const timer = window.setTimeout(() => setLarge(saved), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const toggle = () => {
    const next = !large;
    setLarge(next);
    if (next) document.documentElement.dataset.font = "large"; else delete document.documentElement.dataset.font;
    try { window.localStorage.setItem("cmp-font", next ? "large" : "normal"); } catch { /* storage blocked */ }
  };
  return <button type="button" className="capp-link-button" onClick={toggle} aria-pressed={large} aria-label={large ? "Texto normal" : "Aumentar o texto"}><strong>{large ? "A" : "A+"}</strong></button>;
}
