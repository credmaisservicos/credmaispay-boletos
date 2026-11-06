"use client";

import { useEffect } from "react";
import { applyTheme, parseTheme, THEME_CHANGE_EVENT, THEME_STORAGE_KEY } from "@/lib/ui/theme";

/** Keeps the system preference and other tabs in sync after the first-paint script. */
export function ThemeSync() {
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => applyTheme(parseTheme(document.documentElement.dataset.themePreference));
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
      applyTheme(parseTheme(event.newValue));
      window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    };
    update();
    media.addEventListener("change", update);
    window.addEventListener("storage", onStorage);
    return () => {
      media.removeEventListener("change", update);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return null;
}
