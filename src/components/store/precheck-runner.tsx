"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { precheckDocument } from "@/app/actions/ux-wave";

/**
 * Runs the AI pre-check of the documents that have none yet, one at a time, right after the page opens,
 * then refreshes the page so each result shows next to its document. `retry` lists failed checks the store
 * may ask again. Advisory only; the submission is never blocked.
 */
export function PrecheckRunner({ pending, retry }: { pending: string[]; retry: string[] }) {
  const router = useRouter();
  const started = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function run(ids: string[]) {
    setBusy(true); setMessage("");
    let limited = false;
    for (const id of ids) {
      const outcome = await precheckDocument(id).catch(() => "unavailable" as const);
      if (outcome === "rate_limited") { limited = true; break; }
      if (outcome === "not_configured") break;
    }
    setBusy(false);
    if (limited) setMessage("Limite de pré-checagens da loja nesta hora. A análise confere os documentos normalmente.");
    router.refresh();
  }

  useEffect(() => {
    if (started.current || !pending.length) return;
    started.current = true;
    const timer = window.setTimeout(() => void run(pending), 0);
    return () => window.clearTimeout(timer);
    // Runs once per page view for the documents without a pre-check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!busy && !message && !retry.length) return null;
  return <p className="precheck-runner" role="status">
    <Sparkles size={13} aria-hidden /> {busy ? "A IA está conferindo os documentos (leva alguns segundos)…" : message || "Algumas pré-checagens não saíram."}
    {!busy && retry.length > 0 && <button type="button" className="table-link" onClick={() => void run(retry)}>Tentar de novo</button>}
  </p>;
}
