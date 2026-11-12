"use client";

import { ThemeToggle } from "@/components/theme-toggle";
import { MuteAlerts } from "@/components/shell/mute-alerts";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Form from "next/form";
import { Search, SlidersHorizontal } from "lucide-react";

const SCALES = [0.95, 1, 1.08, 1.16];

/**
 * Global search (press "/" to focus), font size (A− / A+, remembered in this browser) and
 * "n" for a new request in the store panel. Shortcuts are ignored while typing in a field.
 */
export function TopbarTools({ area }: { area: "operator" | "store" }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  // Text size is applied straight to the page (no React state), so it never re-renders the shell.
  useEffect(() => {
    let stored = 1;
    try { stored = Number(localStorage.getItem("ui-scale") ?? "1") || 1; } catch { /* storage blocked */ }
    if (stored !== 1) { document.documentElement.style.zoom = String(stored); document.documentElement.style.setProperty("--page-zoom", String(stored)); }
  }, []);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === "/") { event.preventDefault(); input.current?.focus(); }
      if (event.key === "n" && area === "store") router.push("/loja/solicitacoes/nova");
      if (event.key === "f" && area === "operator") router.push("/operador/fila");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [area, router]);

  const step = (direction: 1 | -1) => {
    const current = Number(document.documentElement.style.zoom || "1");
    const index = SCALES.indexOf(current);
    const next = SCALES[Math.min(SCALES.length - 1, Math.max(0, (index < 0 ? 1 : index) + direction))];
    document.documentElement.style.zoom = next === 1 ? "" : String(next);
    // Full-height areas (sidebar) divide by the zoom so they still reach the bottom of the screen.
    if (next === 1) document.documentElement.style.removeProperty("--page-zoom"); else document.documentElement.style.setProperty("--page-zoom", String(next));
    try { localStorage.setItem("ui-scale", String(next)); } catch { /* storage blocked */ }
  };

  return <div className="topbar-tools">
    <Form role="search" action={area === "operator" ? "/operador/busca" : "/loja/busca"} className="topbar-search">
      <Search size={14} aria-hidden />
      <label className="screen-reader-only" htmlFor="global-search">Buscar cliente, CPF ou protocolo</label>
      <input ref={input} id="global-search" name="q" type="search" placeholder={area === "operator" ? "Buscar cliente, CPF, protocolo ou loja" : "Buscar cliente, CPF ou protocolo"} minLength={2} maxLength={100} />
      <kbd aria-hidden>/</kbd>
    </Form>
    {/* Appearance, alert sound and text size are occasional settings: one menu keeps the bar to search, alerts and actions. */}
    <details className="topbar-prefs">
      <summary aria-label="Preferências de exibição" title="Preferências de exibição"><SlidersHorizontal size={16} aria-hidden /></summary>
      <div className="topbar-prefs-panel">
        <ThemeToggle />
        <div className="topbar-prefs-row"><span>Som dos alertas</span><MuteAlerts /></div>
        <div className="font-steps" role="group" aria-label="Tamanho do texto">
          <span>Tamanho do texto</span>
          <button type="button" onClick={() => step(-1)} aria-label="Diminuir texto">A−</button>
          <button type="button" onClick={() => step(1)} aria-label="Aumentar texto">A+</button>
        </div>
      </div>
    </details>
  </div>;
}
