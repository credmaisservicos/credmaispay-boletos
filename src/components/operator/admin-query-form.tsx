"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import type { ReactNode } from "react";
import { submitSearch } from "@/app/actions/search";
import { hasPreviewBrowserMarker } from "@/lib/preview/policy.mjs";

export function AdminQueryForm({ to, name, value, placeholder, hidden = {}, children }: { to: string; name: string; value?: string; placeholder: string; hidden?: Record<string, string>; children?: ReactNode }) {
  const [preview, setPreview] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- preview marker exists only in the browser cookie
  useEffect(() => setPreview(hasPreviewBrowserMarker(document.cookie)), []);
  return <form {...(preview ? { action: to, method: "get" as const } : { action: submitSearch })} className={`a2-query-form${children ? " has-filters" : ""}`} role="search">
    {!preview && <input type="hidden" name="to" value={to} />}
    {Object.entries(hidden).map(([key, fieldValue]) => <input key={key} type="hidden" name={key} value={fieldValue} />)}
    <div className="a2-query-line"><Search size={15} aria-hidden="true" />
      <label className="screen-reader-only" htmlFor={`query-${name}`}>{placeholder}</label>
      <input id={`query-${name}`} name={name} defaultValue={value} minLength={2} maxLength={100} autoComplete="off" placeholder={placeholder} />
      <button type="submit">Buscar</button>
    </div>
    {children && <div className="a2-query-controls">{children}</div>}
  </form>;
}
