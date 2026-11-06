"use client";

import { useId, useRef, type ReactNode } from "react";
import { Ellipsis, X } from "lucide-react";

/** Native dialog keeps actions above scrolling tables and supplies Escape/focus handling. */
export function ActionMenu({ children, label = "Ações", title = "Ações do registro" }: {
  children: ReactNode;
  label?: string;
  title?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  return <div className="record-actions">
    <button className="button-secondary record-actions-trigger" type="button" aria-haspopup="dialog" aria-label={`${label}: ${title}`} onClick={() => dialog.current?.showModal()}>
      <Ellipsis size={17} aria-hidden="true" />{label}
    </button>
    <dialog ref={dialog} className="record-actions-dialog" aria-labelledby={heading} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="record-actions-surface">
        <header><h2 id={heading}>{title}</h2><button className="record-actions-close" type="button" aria-label="Fechar ações" onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button></header>
        <div className="record-actions-body" onClick={(event) => { if ((event.target as HTMLElement).closest("a[href]")) dialog.current?.close(); }}>{children}</div>
      </div>
    </dialog>
  </div>;
}
