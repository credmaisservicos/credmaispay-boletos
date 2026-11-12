"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type InputHTMLAttributes } from "react";
import { sealSearchTerm } from "@/app/actions/search";

/**
 * Search field that updates `?q=` while typing (300 ms pause, history replaced, back to page 1, other filters kept).
 * A full CPF/CNPJ goes as the sealed `?ref=` instead, so the digits never reach the URL.
 * It stays a plain input of the search form, so searching still works without JS.
 */
export function LiveSearchInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const router = useRouter();
  const timer = useRef<number | null>(null);
  const typed = useRef("");
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  return <input {...props} onChange={(event) => {
    const value = event.currentTarget.value.trim();
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      if (typed.current === value) return;
      typed.current = value;
      // The read-only demo refuses the action: its fictitious term stays plain.
      const digits = value.replace(/\D/g, "").length;
      const ref = /^[\d.\-/\s]+$/.test(value) && (digits === 11 || digits === 14) ? await sealSearchTerm(value).catch(() => null) : null;
      if (typed.current !== value) return; // a newer term arrived while sealing
      const search = new URLSearchParams(window.location.search);
      search.delete("q"); search.delete("ref"); search.delete("pagina");
      if (ref) search.set("ref", ref); else if (value) search.set("q", value);
      const query = search.toString();
      router.replace(query ? `${window.location.pathname}?${query}` : window.location.pathname, { scroll: false });
    }, 300);
  }} />;
}
