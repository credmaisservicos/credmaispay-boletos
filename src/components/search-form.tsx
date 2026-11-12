"use client";

import { useEffect, useState, type FormHTMLAttributes } from "react";
import { submitSearch } from "@/app/actions/search";
import { hasPreviewBrowserMarker } from "@/lib/preview/policy.mjs";

/**
 * Search box posted to a Server Action, so a typed CPF/CNPJ reaches the page as a sealed reference and never as
 * plain digits in the URL. The read-only demo refuses POSTs and holds only fictitious data: there it stays a GET form.
 */
export function SearchForm({ to, children, ...props }: Omit<FormHTMLAttributes<HTMLFormElement>, "action" | "method"> & { to: string }) {
  const [preview, setPreview] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the cookie exists only in the browser
  useEffect(() => setPreview(hasPreviewBrowserMarker(document.cookie)), []);
  return <form {...props} {...(preview ? { action: to, method: "get" } : { action: submitSearch })}>
    {!preview && <input type="hidden" name="to" value={to} />}
    {children}
  </form>;
}
