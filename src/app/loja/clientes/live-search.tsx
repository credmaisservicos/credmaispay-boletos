"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from "react";
import { Search } from "lucide-react";
import { sealSearchTerm } from "@/app/actions/search";
import { termForUrl } from "@/lib/ui/search-seal";

/**
 * Search field that updates `?q=` while typing (300 ms pause, history replaced, back to page 1, other filters kept).
 * A full CPF/CNPJ goes as the sealed `?ref=` instead, so the digits never reach the URL.
 * It stays a plain input of the search form, so searching still works without JS.
 */
export function LiveSearchInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const router = useRouter();
  const field = useRef<HTMLInputElement>(null);
  const timer = useRef<number | null>(null);
  const revision = useRef(0);
  const [failed, setFailed] = useState(false);
  const errorId = useId();
  useEffect(() => {
    const form = field.current?.form;
    const cancelSearch = () => {
      revision.current++;
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
    form?.addEventListener("submit", cancelSearch, true);
    return () => {
      form?.removeEventListener("submit", cancelSearch, true);
      cancelSearch();
    };
  }, []);

  return <>
    <label className="lt-search">
      <Search size={16} aria-hidden />
      <span className="screen-reader-only">Buscar cliente</span>
        <input {...props} ref={field} aria-invalid={failed || undefined} aria-describedby={failed ? errorId : undefined} onChange={(event) => {
          const value = event.currentTarget.value.trim();
          const current = ++revision.current;
          const pathname = window.location.pathname;
          if (timer.current !== null) window.clearTimeout(timer.current);
          setFailed(false);
          timer.current = window.setTimeout(async () => {
            const sealed = await termForUrl(value, sealSearchTerm);
            if (revision.current !== current || window.location.pathname !== pathname) return;
            setFailed("failed" in sealed);
            if ("failed" in sealed) return; // a document never goes to the URL as text: keep the page and let the user retry
            const search = new URLSearchParams(window.location.search);
            search.delete("q"); search.delete("ref"); search.delete("pagina");
            if ("ref" in sealed) search.set("ref", sealed.ref); else if (sealed.text) search.set("q", sealed.text);
            const query = search.toString();
            router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
          }, 300);
        }} />
    </label>
    <button className="lt-submit" type="submit">Buscar</button>
    {failed && <span id={errorId} className="field-error" role="alert">Não foi possível proteger o documento. Pressione Buscar para tentar de novo.</span>}
  </>;
}
