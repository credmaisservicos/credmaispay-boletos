"use client";

import { useEffect, useState, type ReactNode } from "react";

/** Wall display: shows one scene at a time and moves to the next every `seconds`. Reduced motion shows all scenes stacked (CSS) and still. */
export function TvRotator({ scenes, seconds = 12 }: { scenes: { key: string; title: string; body: ReactNode }[]; seconds?: number }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || scenes.length < 2) return;
    // Reduced motion: scenes stay stacked (CSS) and nothing rotates.
    const timer = setTimeout(() => { if (!matchMedia("(prefers-reduced-motion: reduce)").matches) setIndex((index + 1) % scenes.length); }, seconds * 1000);
    return () => clearTimeout(timer);
  }, [index, paused, scenes.length, seconds]);
  return <div className="tvw-stage">
    <nav className="tvw-dots" aria-label="Cenas do painel">{scenes.map((scene, slot) => <button key={scene.key} type="button" aria-current={slot === index ? "true" : undefined} onClick={() => setIndex(slot)}>{scene.title}{slot === index && !paused && <i key={index} style={{ animationDuration: `${seconds}s` }} aria-hidden="true" />}</button>)}<button type="button" onClick={() => setPaused((previous) => !previous)}>{paused ? "Retomar rotação" : "Pausar rotação"}</button></nav>
    {scenes.map((scene, slot) => <section key={scene.key} className="tvw-scene" hidden={slot !== index} aria-label={scene.title}>{scene.body}</section>)}
  </div>;
}
