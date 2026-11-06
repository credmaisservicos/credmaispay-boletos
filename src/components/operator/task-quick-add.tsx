"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { LoaderCircle, Plus, Save, X } from "lucide-react";
import { createTask } from "@/app/actions/operator-tools";
import "./tasks.css";

export function TaskSubmitButton({ children, pendingLabel, className = "button-primary" }: { children: ReactNode; pendingLabel: string; className?: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" className={className} disabled={pending} aria-busy={pending} data-task-submit>
    {pending ? <><LoaderCircle size={16} className="task-saving-icon" aria-hidden="true" />{pendingLabel}</> : children}
  </button>;
}

export function TaskFields({ prefix, title = "", due = "" }: { prefix: string; title?: string; due?: string }) {
  return <div className="task-fields">
    <div className="form-field"><label htmlFor={`${prefix}-title`}>O que você precisa fazer?</label>
      <input id={`${prefix}-title`} name="title" defaultValue={title} required minLength={2} maxLength={200} autoComplete="off" placeholder="Ex.: ligar para combinar um retorno" />
    </div>
    <div className="form-field"><label htmlFor={`${prefix}-due`}>Data e horário</label>
      <input id={`${prefix}-due`} name="due_at" type="datetime-local" defaultValue={due} required aria-describedby={`${prefix}-timezone`} />
      <small id={`${prefix}-timezone`} className="form-microcopy">Horário de Brasília.</small>
    </div>
  </div>;
}

/** Personal reminder, also available from an application. */
export function TaskQuickAdd({ applicationId, saleId, back, initialOpen = false }: { applicationId?: string; saleId?: string; back: string; initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  return <div className={`task-create${open ? " is-open" : ""}`}>
    <button type="button" ref={trigger} className="button-primary task-create-trigger" aria-expanded={open} aria-controls={`${id}-form`} onClick={() => setOpen(!open)}>
      <Plus size={17} aria-hidden="true" /> Novo lembrete
    </button>
    <div id={`${id}-form`} className="task-create-panel" hidden={!open} onKeyDown={event => { if (event.key === "Escape") close(); }}>
      <div className="task-panel-heading"><div><h2>Novo lembrete</h2><p>Escolha o que fazer e quando receber o aviso.</p></div>
        <button type="button" className="task-close" onClick={close} aria-label="Fechar criação de lembrete"><X size={18} aria-hidden="true" /></button>
      </div>
      <form action={createTask} className="task-form">
        {applicationId && <input type="hidden" name="application_id" value={applicationId} />}
        {saleId && <input type="hidden" name="sale_id" value={saleId} />}
        <input type="hidden" name="back" value={back} />
        <TaskFields prefix={id} />
        <div className="task-form-actions"><TaskSubmitButton pendingLabel="Salvando…"><Save size={16} aria-hidden="true" /> Salvar lembrete</TaskSubmitButton>
          <button className="button-secondary" type="button" onClick={close}>Cancelar</button>
        </div>
      </form>
    </div>
  </div>;
}
