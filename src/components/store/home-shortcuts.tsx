"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Calculator, CalendarClock, FileUp, Inbox, Package, Search, Settings2, UserRound, type LucideIcon } from "lucide-react";

/** Fixed list of home shortcuts; the server passes only the keys this profile may open. */
const SHORTCUTS: Record<string, { href: string; label: string; icon: LucideIcon }> = {
  simulador: { href: "/loja/simulador", label: "Simular parcelas", icon: Calculator },
  importar_clientes: { href: "/loja/clientes/importar", label: "Importar clientes", icon: FileUp },
  importar_produtos: { href: "/loja/produtos/importar", label: "Importar produtos", icon: FileUp },
  consulta: { href: "/loja/consulta", label: "Ver cadastro pelo CPF", icon: Search },
  clientes: { href: "/loja/clientes", label: "Clientes", icon: UserRound },
  fichas: { href: "/loja/fichas", label: "Fichas online", icon: Inbox },
  produtos: { href: "/loja/produtos", label: "Produtos", icon: Package },
  recebimentos: { href: "/loja/repasses", label: "Recebimentos", icon: CalendarClock },
};
const STORAGE_KEY = "loja-home-atalhos";
const MAX = 4;
const CHANGED = "loja-home-atalhos-alterados";
const subscribe = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => { window.removeEventListener("storage", onChange); window.removeEventListener(CHANGED, onChange); };
};
const readSaved = () => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } };

/** Header shortcuts of the store home: up to four, chosen from a fixed list and kept in this browser (keys only, no personal data). */
export function HomeShortcuts({ allowed, defaults }: { allowed: string[]; defaults: string[] }) {
  // Server render and first paint use the defaults; the saved choice applies after hydration.
  const raw = useSyncExternalStore(subscribe, readSaved, () => null);
  let chosen = defaults;
  try {
    const saved: unknown = raw ? JSON.parse(raw) : null;
    // Only known, allowed keys survive (a profile change drops the rest).
    if (Array.isArray(saved)) chosen = saved.filter((key): key is string => typeof key === "string" && allowed.includes(key)).slice(0, MAX);
  } catch { /* unreadable value: keep the defaults */ }
  const toggle = (key: string, on: boolean) => {
    const next = on ? [...chosen, key].slice(0, MAX) : chosen.filter((item) => item !== key);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); window.dispatchEvent(new Event(CHANGED)); } catch { /* storage blocked */ }
  };

  return <div className="ob-acts home-shortcuts">
    {chosen.map((key) => { const item = SHORTCUTS[key]; if (!item) return null; const Icon = item.icon; return <Link key={key} className="ob-btn" href={item.href}><Icon size={16} aria-hidden /> {item.label}</Link>; })}
    <details className="home-shortcuts-edit">
      <summary className="ob-btn" aria-label="Escolher atalhos" title="Escolher atalhos"><Settings2 size={16} aria-hidden /></summary>
      <fieldset>
        <legend>Atalhos favoritos (até {MAX})</legend>
        {allowed.map((key) => { const item = SHORTCUTS[key]; if (!item) return null; const on = chosen.includes(key); return <label key={key}>
          <input type="checkbox" checked={on} disabled={!on && chosen.length >= MAX} onChange={(event) => toggle(key, event.target.checked)} /> {item.label}
        </label>; })}
        <small>{chosen.length} de {MAX} escolhidos. Fica salvo neste navegador.</small>
      </fieldset>
    </details>
  </div>;
}
