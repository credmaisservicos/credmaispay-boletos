"use client";

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";

const HOLD_MS = 1200;

/**
 * Accept button that fills while pressed and submits its form when full, so a stray tap does not sign.
 * Keyboard and screen readers (click with detail 0) submit directly; the form still validates the checkbox and name.
 */
export function HoldToAccept({ busy, label, icon }: { busy: boolean; label: string; icon: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const frame = useRef(0);
  const [phase, setPhase] = useState<"idle" | "holding" | "short">("idle");

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const setProgress = (value: number, animate = false) => {
    const node = button.current;
    if (!node) return;
    node.style.transition = animate ? "--acc-hold .3s ease" : "";
    node.style.setProperty("--acc-hold", String(value));
  };
  const submit = () => button.current?.form?.requestSubmit();

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (busy || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const began = performance.now();
    setPhase("holding");
    const tick = () => {
      const progress = Math.min(1, (performance.now() - began) / HOLD_MS);
      setProgress(progress);
      if (progress < 1) { frame.current = requestAnimationFrame(tick); return; }
      frame.current = 0;
      setPhase("idle");
      navigator.vibrate?.(15);
      submit();
      setProgress(0, true);
    };
    frame.current = requestAnimationFrame(tick);
  }
  function stop() {
    if (!frame.current) return;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    setProgress(0, true);
    setPhase("short");
  }

  return <div className="acc-hold-wrap">
    {/* data-intent-locked: keeps the global button palette (ButtonColors) from repainting it as a green outline. */}
    <button ref={button} type="button" data-intent-locked="1" className={`acc-hold${phase === "holding" ? " is-holding" : ""}`} disabled={busy}
      onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => { if (event.detail === 0) submit(); }}>
      <span className="acc-hold-fill" aria-hidden />
      <span className="acc-hold-label">{icon} {label}</span>
    </button>
    <p className="acc-hold-hint" aria-live="polite">{busy ? "" : phase === "holding" ? "Continue segurando…" : phase === "short" ? "Segure o botão até a barra completar." : "Toque e segure o botão para aceitar."}</p>
  </div>;
}
