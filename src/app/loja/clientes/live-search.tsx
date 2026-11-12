"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type InputHTMLAttributes } from "react";

/**
 * Search field that updates `?q=` while typing (300 ms pause, history replaced, back to page 1, other filters kept).
 * It stays a plain input of the GET form, so searching still works without JS.
 */
export function LiveSearchInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const router = useRouter();
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  return <input {...props} onChange={(event) => {
    const value = event.currentTarget.value.trim();
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const search = new URLSearchParams(window.location.search);
      if ((search.get("q") ?? "") === value) return;
      if (value) search.set("q", value); else search.delete("q");
      search.delete("pagina");
      const query = search.toString();
      router.replace(query ? `${window.location.pathname}?${query}` : window.location.pathname, { scroll: false });
    }, 300);
  }} />;
}
