"use client";

import { useEffect, useState } from "react";
import { Contrast, Moon, Sun } from "lucide-react";

const THEMES = ["light", "dark", "contrast"] as const;
type Theme = (typeof THEMES)[number];
const LABEL: Record<Theme, string> = { light: "Tema claro", dark: "Modo escuro", contrast: "Alto contraste" };

/** Light / dark / high-contrast theme, remembered on this device. */
export function ThemeToggle({ className = "button-secondary" }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    let saved: Theme = "light";
    try { const value = window.localStorage.getItem("cmp-theme"); if (value && (THEMES as readonly string[]).includes(value)) saved = value as Theme; } catch { /* storage blocked */ }
    document.documentElement.dataset.theme = saved;
    const timer = window.setTimeout(() => setTheme(saved), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const next = () => {
    const value = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    setTheme(value);
    document.documentElement.dataset.theme = value;
    try { window.localStorage.setItem("cmp-theme", value); } catch { /* storage blocked */ }
  };
  const Icon = theme === "dark" ? Moon : theme === "contrast" ? Contrast : Sun;
  return <button type="button" className={className} onClick={next} title={`${LABEL[theme]} (toque para trocar)`} aria-label={`Tema: ${LABEL[theme]}. Trocar`}><Icon size={16} /></button>;
}
