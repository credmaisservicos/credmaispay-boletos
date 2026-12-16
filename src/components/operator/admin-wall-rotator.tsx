"use client";

import { useEffect, useState, type ReactNode } from "react";

type WallScene = { id: string; title: string; children: ReactNode };

export function AdminWallRotator({ scenes, seconds = 12 }: { scenes: WallScene[]; seconds?: number }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || scenes.length < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setActive((value) => (value + 1) % scenes.length), seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [active, paused, scenes.length, seconds]);
  return <div className="a2-wall-stage">
    <nav className="a2-wall-controls" aria-label="Painéis de indicadores">{scenes.map((scene, index) => <button type="button" key={scene.id} aria-current={active === index ? "true" : undefined} onClick={() => setActive(index)}>{scene.title}</button>)}<button type="button" onClick={() => setPaused((value) => !value)}>{paused ? "Retomar rotação" : "Pausar rotação"}</button></nav>
    {scenes.map((scene, index) => <section key={scene.id} className="a2-wall-scene" hidden={active !== index} aria-label={scene.title}>{scene.children}</section>)}
  </div>;
}
