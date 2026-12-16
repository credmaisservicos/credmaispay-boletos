"use client";

import { useEffect, useState } from "react";
import { Contrast, Moon, Monitor, SlidersHorizontal, Sun, Volume2, VolumeX } from "lucide-react";
import { useRouter } from "next/navigation";
import { applyTheme, parseTheme, THEME_CHANGE_EVENT, THEME_OPTIONS, THEME_STORAGE_KEY, type ThemePreference } from "@/lib/ui/theme";

const SCALES = [0.95, 1, 1.08, 1.16];

export function AdminDisplayPreferences() {
  const router = useRouter();
  const [theme, setTheme] = useState<ThemePreference>("light");
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const update = () => setTheme(parseTheme(document.documentElement.dataset.themePreference));
    update();
    window.addEventListener(THEME_CHANGE_EVENT, update);
    let savedScale = 1;
    let muteUntil = 0;
    try {
      savedScale = Number(localStorage.getItem("ui-scale") ?? "1") || 1;
      muteUntil = Number(localStorage.getItem("cmp-mute-until") ?? 0);
    } catch { /* Preferences still work for this visit when storage is blocked. */ }
    if (savedScale !== 1) {
      document.documentElement.style.zoom = String(savedScale);
      document.documentElement.style.setProperty("--page-zoom", String(savedScale));
    }
    const timer = window.setTimeout(() => setMuted(muteUntil > Date.now()), 0);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, update);
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open], [role=dialog], [aria-modal=true]")) return;
      if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && event.code === "KeyF") {
        event.preventDefault();
        router.push("/operador/fila");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  const setScale = (direction: -1 | 1) => {
    const current = Number(document.documentElement.style.zoom || "1");
    const index = SCALES.indexOf(current);
    const next = SCALES[Math.min(SCALES.length - 1, Math.max(0, (index < 0 ? 1 : index) + direction))];
    document.documentElement.style.zoom = next === 1 ? "" : String(next);
    if (next === 1) document.documentElement.style.removeProperty("--page-zoom");
    else document.documentElement.style.setProperty("--page-zoom", String(next));
    try { localStorage.setItem("ui-scale", String(next)); } catch { /* The scale still applies for this visit. */ }
  };

  const updateTheme = (value: string) => {
    const next = parseTheme(value);
    applyTheme(next);
    setTheme(next);
    try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch { /* The theme still applies for this visit. */ }
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    try { localStorage.setItem("cmp-mute-until", String(nextMuted ? Date.now() + 3600_000 : 0)); } catch { /* The preference still applies for this visit. */ }
  };

  const ThemeIcon = theme === "dark" ? Moon : theme === "contrast" ? Contrast : theme === "light" ? Sun : Monitor;
  return <details className="admin-display-prefs">
    <summary aria-label="Preferências de exibição" title="Preferências de exibição"><SlidersHorizontal size={16} aria-hidden="true" /></summary>
    <div className="admin-display-panel">
      <label className="admin-display-theme"><span><ThemeIcon size={15} aria-hidden="true" /> Aparência</span><select aria-label="Aparência" value={theme} onChange={(event) => updateTheme(event.target.value)}>{THEME_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      <div className="admin-display-row"><span>Som dos alertas</span><button type="button" className="admin-display-toggle" aria-pressed={muted} aria-label={muted ? "Reativar alertas e som da fila" : "Silenciar alertas e som da fila por uma hora"} onClick={toggleMute}>{muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}<span>{muted ? "Silenciado" : "Ativo"}</span></button></div>
      <div className="admin-display-row" role="group" aria-label="Tamanho do texto"><span>Tamanho do texto</span><div><button type="button" onClick={() => setScale(-1)} aria-label="Diminuir texto">A−</button><button type="button" onClick={() => setScale(1)} aria-label="Aumentar texto">A+</button></div></div>
      <small>Atalho da fila: Alt + Shift + F</small>
    </div>
  </details>;
}
