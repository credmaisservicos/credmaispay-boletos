"use client";

import { useSyncExternalStore } from "react";
import { Check } from "lucide-react";

// Only guide slugs (public, static content) live in this device's storage; never personal data.
const KEY = "credmais.tutorial.lidos";
const EVENT = "credmais-tutorial-lidos";
const EMPTY = "[]";

const read = () => { try { return window.localStorage.getItem(KEY) ?? EMPTY; } catch { return EMPTY; } };
const subscribe = (notify: () => void) => { window.addEventListener("storage", notify); window.addEventListener(EVENT, notify); return () => { window.removeEventListener("storage", notify); window.removeEventListener(EVENT, notify); }; };
const parse = (raw: string) => { try { const value: unknown = JSON.parse(raw); return new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && /^[a-z0-9-]{1,80}$/.test(item)) : []); } catch { return new Set<string>(); } };
const useRead = () => parse(useSyncExternalStore(subscribe, read, () => EMPTY));

function toggle(slug: string) {
  const current = parse(read());
  if (current.has(slug)) current.delete(slug); else current.add(slug);
  try { window.localStorage.setItem(KEY, JSON.stringify([...current])); } catch { /* storage blocked: the mark just does not persist */ }
  window.dispatchEvent(new Event(EVENT));
}

/** Guide page: mark this guide as read on this device. */
export function GuideReadButton({ slug }: { slug: string }) {
  const done = useRead().has(slug);
  return <button className={`ob-chip tu-read${done ? " is-on" : ""}`} type="button" aria-pressed={done} onClick={() => toggle(slug)}>
    <Check size={14} aria-hidden /> {done ? "Lido" : "Marcar como lido"}
  </button>;
}

/** Index: how many guides of a section were read on this device, with a thin bar. */
export function SectionProgress({ slugs }: { slugs: string[] }) {
  const done = useRead();
  const count = slugs.filter((slug) => done.has(slug)).length;
  return <div className="tu-progress"><span className="tu-progress-track" aria-hidden><i style={{ width: `${Math.round(count / Math.max(1, slugs.length) * 100)}%` }} /></span><small>{count} de {slugs.length} lido(s)</small></div>;
}

/** Index: check mark beside a guide already read. */
export function GuideReadMark({ slug }: { slug: string }) {
  return useRead().has(slug) ? <span className="tu-read-mark"><Check size={13} aria-hidden /><span className="screen-reader-only">lido</span></span> : null;
}
