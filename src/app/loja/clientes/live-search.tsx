"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { sealSearchTerm } from "@/app/actions/search";
import { termForUrl } from "@/lib/ui/search-seal";

/**
 * Search field that updates `?q=` while typing (300 ms pause, history replaced, back to page 1, other filters kept).
 * A full CPF/CNPJ goes as the sealed `?ref=` instead, so the digits never reach the URL.
 * It stays a plain input of the search form, so searching still works without JS.
 */
export function LiveSearchInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const router = useRouter();
  const timer = useRef<number | null>(null);
  const typed = useRef("");
  const [failed, setFailed] = useState(false);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  return <><input {...props} aria-invalid={failed || undefined} onChange={(event) => {
    const value = event.currentTarget.value.trim();
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      if (typed.current === value) return;
      typed.current = value;
      const sealed = await termForUrl(value, sealSearchTerm);
      if (typed.current !== value) return; // a newer term arrived while sealing
      setFailed("failed" in sealed);
      if ("failed" in sealed) { typed.current = ""; return; } // a document never goes to the URL as text: keep the page and let the user retry
      const ref = "ref" in sealed ? sealed.ref : null;
      const search = new URLSearchParams(window.location.search);
      search.delete("q"); search.delete("ref"); search.delete("pagina");
      if (ref) search.set("ref", ref); else if (value) search.set("q", value);
      const query = search.toString();
      router.replace(query ? `${window.location.pathname}?${query}` : window.location.pathname, { scroll: false });
    }, 300);
  }} />{failed && <span className="field-error live-search-error" role="alert">Não foi possível proteger o documento na busca. Tente de novo.</span>}</>;
}
