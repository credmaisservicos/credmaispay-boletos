"use client";

import "@/components/erp/erp-modal.css";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

type Confirmation = { title: string; detail: ReactNode; label: string; onConfirm: () => void };

export function useConfirmation() {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const description = useId();
  const [request, setRequest] = useState<Confirmation | null>(null);
  const ask = useCallback((next: Confirmation) => setRequest(next), []);
  useEffect(() => {
    if (request && !ref.current?.open) ref.current?.showModal();
  }, [request]);

  const dialog = <dialog ref={ref} className="record-actions-dialog" aria-labelledby={heading} aria-describedby={description} onClose={() => setRequest(null)}>
    {request && <section className="record-actions-surface">
      <header><h2 id={heading}>{request.title}</h2></header>
      <div id={description}>{request.detail}</div>
      <div className="inline-actions mt-4">
        <button className="button-secondary" type="button" onClick={() => ref.current?.close()}>Cancelar</button>
        <button className="button-primary" type="button" onClick={() => { ref.current?.close(); request.onConfirm(); }}>{request.label}</button>
      </div>
    </section>}
  </dialog>;
  return { ask, dialog };
}
