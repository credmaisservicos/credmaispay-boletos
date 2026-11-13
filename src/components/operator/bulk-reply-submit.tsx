"use client";

import { useEffect, useState } from "react";
import { PendingSubmit } from "@/components/pending-submit";
import { BULK_REPLY_LIMIT } from "@/lib/operator/bulk-reply";

/** Submit of the bulk reply form: counts the marked requests and blocks more than the limit instead of cutting them silently. */
export function BulkReplySubmit({ formId }: { formId: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const read = () => setCount(document.querySelectorAll(`input[name="ids"][form="${formId}"]:checked`).length);
    read();
    document.addEventListener("change", read);
    return () => document.removeEventListener("change", read);
  }, [formId]);
  const over = count - BULK_REPLY_LIMIT;
  return <>
    <PendingSubmit className="button-secondary" pendingLabel="Respondendo…" disabled={over > 0}>Responder selecionados</PendingSubmit>
    <small className={over > 0 ? "field-error" : "form-microcopy"} role="status">{count} marcado(s) de até {BULK_REPLY_LIMIT}{over > 0 ? `. Desmarque ${over} para responder.` : ""}</small>
  </>;
}
