"use client";

import "@/components/erp/erp-modal.css";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/**
 * A row or card action that opens its form in a modal instead of expanding in place.
 * The form inside is a normal (server action) form; submitting navigates, which closes the modal.
 */
export function ModalAction({ label, title, subtitle, children, triggerClassName = "disclosure-button", tone, wide = false, defaultOpen = false }: {
  /** Text of the button that opens the modal. */
  label: ReactNode;
  /** Modal heading (defaults to the label when it is text). */
  title?: string;
  /** What the action applies to, e.g. "Parcela 2/6 · Maria Souza". */
  subtitle?: ReactNode;
  children: ReactNode;
  triggerClassName?: string;
  /** "danger" marks destructive actions (cancel, revoke, delete). */
  tone?: "danger";
  wide?: boolean;
  /** Opens on load, e.g. to show a validation error returned by the form. */
  defaultOpen?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => { if (defaultOpen && !dialog.current?.open) dialog.current?.showModal(); }, [defaultOpen]);
  return <>
    <button type="button" className={`${triggerClassName}${tone === "danger" ? " is-danger" : ""}`} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>{label}</button>
    <dialog ref={dialog} className={`record-actions-dialog modal-action${wide ? " is-wide" : ""}${tone === "danger" ? " is-danger" : ""}`} aria-labelledby={heading} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="record-actions-surface">
        <header><button className="sheet-cancel" type="button" onClick={() => dialog.current?.close()}>Cancelar</button><div><h2 id={heading}>{title ?? label}</h2>{subtitle && <p className="form-microcopy !m-0">{subtitle}</p>}</div><button className="record-actions-close" type="button" aria-label="Fechar" onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button></header>
        <div className="modal-action-body">{children}</div>
        <button className="button-secondary modal-action-cancel" type="button" onClick={() => dialog.current?.close()}>Cancelar</button>
      </div>
    </dialog>
  </>;
}
