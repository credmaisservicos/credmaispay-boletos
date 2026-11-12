"use client";

import { useEffect, useRef } from "react";

/**
 * A number that counts up from zero when it appears. The final text is rendered on the server, so
 * readers, screen readers and reduced-motion users always get the real value.
 */
export function CountUp({ value, format = "number", className }: { value: number; format?: "number" | "brl" | "percent"; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const render = (n: number) => format === "brl" ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: n >= 1000 ? 0 : 2 }).format(n / 100)
    : format === "percent" ? `${Math.round(n)}%` : new Intl.NumberFormat("pt-BR").format(Math.round(n));
  useEffect(() => {
    const el = ref.current;
    if (!el || !value || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / 900);
      el.textContent = render(value * (1 - Math.pow(1 - p, 3)));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- render depends only on format, fixed per instance
  }, [value, format]);
  return <span ref={ref} className={className}>{render(value)}</span>;
}
