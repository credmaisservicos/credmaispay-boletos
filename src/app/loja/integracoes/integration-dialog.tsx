"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";

export function IntegrationLauncher({ label, children }: {
  label: string;
  children: (requestId: string, close: () => void) => ReactNode;
}) {
  const [requestId, setRequestId] = useState<string | null>(null);

  return <>
    <button className="button-primary" type="button" aria-haspopup="dialog"
      onClick={() => setRequestId(crypto.randomUUID())}>{label}</button>
    {requestId && children(requestId, () => setRequestId(null))}
  </>;
}

export function IntegrationDialog({ title, description, children, pending = false, close }: {
  title: string;
  description: string;
  children: ReactNode;
  pending?: boolean;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const caption = useId();
  useEffect(() => { if (dialog.current && !dialog.current.open) dialog.current.showModal(); }, []);

  return <dialog ref={dialog} className="record-actions-dialog modal-action integration-dialog"
    aria-labelledby={heading} aria-describedby={caption} aria-busy={pending}
    onCancel={event => { if (pending) event.preventDefault(); }} onClose={close}>
    <div className="record-actions-surface">
      <header>
        <div><h2 id={heading}>{title}</h2><p id={caption}>{description}</p></div>
        <button className="record-actions-close" type="button" aria-label="Fechar" disabled={pending} onClick={() => dialog.current?.close()}>
          <X size={18} aria-hidden />
        </button>
      </header>
      <div className="modal-action-body">{children}</div>
    </div>
  </dialog>;
}
