"use client";

import { useEffect, useState } from "react";
import type { FormHTMLAttributes, ReactNode } from "react";
import { submitSearch } from "@/app/actions/search";
import { hasPreviewBrowserMarker } from "@/lib/preview/policy.mjs";

export function OperatorInboxLive() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === "/") {
        event.preventDefault();
        document.getElementById("a2-inbox-search")?.focus();
        return;
      }
      if (event.key !== "j" && event.key !== "k") return;
      const rows = [...document.querySelectorAll<HTMLAnchorElement>("a.a2-inbox-row, .task-row a.btn")];
      if (!rows.length) return;
      event.preventDefault();
      const index = rows.indexOf(document.activeElement as HTMLAnchorElement);
      const next = event.key === "j" ? Math.min(rows.length - 1, index + 1) : Math.max(0, index < 0 ? 0 : index - 1);
      rows[next].focus();
      rows[next].scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return null;
}

export function OperatorInboxDocumentSearch({ children, ...props }: Omit<FormHTMLAttributes<HTMLFormElement>, "action" | "method"> & { children: ReactNode }) {
  const [preview, setPreview] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the preview marker exists only in the browser cookie
  useEffect(() => setPreview(hasPreviewBrowserMarker(document.cookie)), []);
  return <form {...props} {...(preview ? { action: "/operador/consultas", method: "get" as const } : { action: submitSearch })}>
    {!preview && <input type="hidden" name="to" value="/operador/consultas" />}
    {children}
  </form>;
}
