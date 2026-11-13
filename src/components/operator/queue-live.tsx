"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { AutoRefresh } from "@/components/auto-refresh";

const EVENT = "queue-flag-change";
const subscribe = (notify: () => void) => { window.addEventListener(EVENT, notify); window.addEventListener("storage", notify); return () => { window.removeEventListener(EVENT, notify); window.removeEventListener("storage", notify); }; };
/** A yes/no preference kept in this browser only. */
function useStoredFlag(key: string) {
  const on = useSyncExternalStore(subscribe, () => localStorage.getItem(key) === "1", () => false);
  const set = (value: boolean) => { localStorage.setItem(key, value ? "1" : "0"); window.dispatchEvent(new Event(EVENT)); };
  return [on, set] as const;
}

/** "Silenciar alertas por 1 hora" (top bar) also covers this beep; the permanent switch below stays as the analyst left it. */
const muted = () => { try { return Number(localStorage.getItem("cmp-mute-until") ?? 0) > Date.now(); } catch { return false; } };

/** A short beep (Web Audio, no file). Browsers allow it because the analyst already clicked the toggle. */
function beep() {
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(.15, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .25);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + .25);
    oscillator.onended = () => void context.close();
  } catch { /* No audio available: the board still updates. */ }
}

/**
 * Live behaviour of the queue board: refreshes from the server, beeps when the number of open requests
 * grows (if the analyst turned the sound on) and offers focus mode (hides the side menu via a class on <html>).
 */
export function QueueLive({ count, seconds = 30 }: { count: number; seconds?: number }) {
  const [sound, setSound] = useStoredFlag("queue-sound");
  const [focus, setFocus] = useStoredFlag("queue-focus");
  const previous = useRef<number | null>(null);
  useEffect(() => {
    if (sound && previous.current !== null && count > previous.current && !muted()) beep();
    previous.current = count;
  }, [count, sound]);
  useEffect(() => {
    document.documentElement.classList.toggle("credit-focus", focus);
    return () => document.documentElement.classList.remove("credit-focus");
  }, [focus]);
  return <>
    <AutoRefresh seconds={seconds} />
    <button type="button" role="switch" aria-checked={sound} className={`qb-toggle${sound ? " is-on" : ""}`} onClick={() => { setSound(!sound); if (!sound) beep(); }}><i aria-hidden="true" />Som ao chegar ficha</button>
    <button type="button" role="switch" aria-checked={focus} className={`qb-toggle${focus ? " is-on" : ""}`} onClick={() => setFocus(!focus)}><i aria-hidden="true" />Modo foco</button>
  </>;
}
