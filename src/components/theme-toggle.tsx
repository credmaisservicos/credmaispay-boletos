"use client";

import { useSyncExternalStore } from "react";
import { ChevronDown, Contrast, Monitor, Moon, Sun } from "lucide-react";
import { applyTheme, parseTheme, THEME_CHANGE_EVENT, THEME_OPTIONS, THEME_STORAGE_KEY } from "@/lib/ui/theme";

function subscribe(onChange: () => void) {
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(THEME_CHANGE_EVENT, onChange);
}
const getSnapshot = () => parseTheme(document.documentElement.dataset.themePreference);
const getServerSnapshot = () => "light" as const;

/** An explicit, accessible appearance choice, shared across all app areas. */
export function ThemeToggle({ className = "button-secondary", systemLabel, showChevron = false }: { className?: string; showChevron?: boolean; /** Store panel calls the system option "Automático". */ systemLabel?: string }) {
  const preference = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const Icon = preference === "dark" ? Moon : preference === "contrast" ? Contrast : preference === "light" ? Sun : Monitor;
  return <label className={`theme-picker ${className}`}>
    <Icon size={16} aria-hidden />
    <span className="screen-reader-only">Aparência</span>
    <select aria-label="Aparência" value={preference} onChange={(event) => {
      const next = parseTheme(event.target.value);
      applyTheme(next);
      try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch { /* The choice still applies when storage is blocked. */ }
      window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    }}>
      {THEME_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.value === "system" && systemLabel ? systemLabel : option.label}</option>)}
    </select>
    {showChevron && <ChevronDown className="theme-picker-chevron" size={16} aria-hidden />}
  </label>;
}
