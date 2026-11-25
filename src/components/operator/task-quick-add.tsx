"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { LoaderCircle, Plus, Save, X } from "lucide-react";
import { createTask } from "@/app/actions/operator-tools";
import { QUICK_TIMES, quickTime, type QuickTime } from "@/lib/operator/quick-times";
import { REPEAT_RULES } from "@/lib/operator/task-repeat";
import "./tasks.css";

export function TaskSubmitButton({ children, pendingLabel, className = "button-primary", name, value }: { children: ReactNode; pendingLabel: string; className?: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" name={name} value={value} className={className} disabled={pending} aria-busy={pending} data-task-submit>
    {pending ? <><LoaderCircle size={16} className="task-saving-icon" aria-hidden="true" />{pendingLabel}</> : children}
  </button>;
}

export type StoreOption = { id: string; name: string };
export type TaskLinkDefaults = { repeat?: string | null; storeId?: string | null; protocolType?: string; protocolId?: string };
const QUICK_OPTIONS: QuickTime[] = ["1h", "amanha", "segunda"];
const QUICK_LABELS: Record<string, string> = { "1h": "Em 1 h", amanha: "Amanhã 9h", segunda: "Segunda 9h" };
/** "yyyy-mm-ddThh:mm" in Brazil time, the value of a datetime-local input. */
const toInputValue = (date: Date) => new Date(date.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 16);

/** `stores` turns on the optional links (protocol, store, customer CPF); the edit form also sends `link_fields`. */
export function TaskFields({ prefix, title = "", due = "", stores, links = {}, editing = false }: { prefix: string; title?: string; due?: string; stores?: StoreOption[]; links?: TaskLinkDefaults; editing?: boolean }) {
  const dueInput = useRef<HTMLInputElement>(null);
  const fill = (option: QuickTime) => { if (dueInput.current) { dueInput.current.value = toInputValue(quickTime(option)); dueInput.current.focus(); } };
  return <div className="task-fields">
    <div className="form-field"><label htmlFor={`${prefix}-title`}>O que você precisa fazer?</label>
      <input id={`${prefix}-title`} name="title" defaultValue={title} required minLength={2} maxLength={200} autoComplete="off" placeholder="Ex.: ligar para combinar um retorno" />
    </div>
    <div className="form-field"><label htmlFor={`${prefix}-due`}>Data e horário</label>
      <input ref={dueInput} id={`${prefix}-due`} name="due_at" type="datetime-local" defaultValue={due} required aria-describedby={`${prefix}-timezone`} />
      <div className="task-quick-times" role="group" aria-label="Horários rápidos">{QUICK_OPTIONS.map(option => <button key={option} type="button" className="button-secondary" title={QUICK_TIMES[option]} onClick={() => fill(option)}>{QUICK_LABELS[option]}</button>)}</div>
      <small id={`${prefix}-timezone`} className="form-microcopy">Horário de Brasília.</small>
    </div>
    <details className="task-field-options" open={Boolean(links.repeat || links.storeId || links.protocolType || links.protocolId)}>
      <summary className="disclosure-button">{stores ? "Repetição e vínculos" : "Repetição"}</summary>
      <div className="task-fields">
        <div className="form-field"><label htmlFor={`${prefix}-repeat`}>Repetir</label>
          <select id={`${prefix}-repeat`} name="repeat_rule" defaultValue={links.repeat ?? ""}><option value="">Não repetir</option>{Object.entries(REPEAT_RULES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          <small className="form-microcopy">Ao concluir, o próximo lembrete é criado sozinho.</small>
        </div>
        {stores && <>
          {editing && <input type="hidden" name="link_fields" value="1" />}
          <div className="form-field"><label htmlFor={`${prefix}-store`}>Loja (opcional)</label>
            <select id={`${prefix}-store`} name="store_id" defaultValue={links.storeId ?? ""}><option value="">Sem loja</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>
          <div className="form-field"><label htmlFor={`${prefix}-cpf`}>CPF do cliente (opcional)</label>
            <input id={`${prefix}-cpf`} name="customer_cpf" inputMode="numeric" autoComplete="off" maxLength={14} />
            <small className="form-microcopy">{editing ? "Deixe em branco para manter o cliente já ligado." : "O cliente precisa estar cadastrado."}</small></div>
          <div className="form-field"><label htmlFor={`${prefix}-protocol-type`}>Tipo de protocolo (opcional)</label>
            <select id={`${prefix}-protocol-type`} name="protocol_type" defaultValue={links.protocolType ?? ""}><option value="">Sem vínculo</option><option value="atendimento">Atendimento</option><option value="pos-venda">Pós-venda</option></select></div>
          <div className="form-field"><label htmlFor={`${prefix}-protocol-id`}>Código completo do protocolo</label>
            <input id={`${prefix}-protocol-id`} name="protocol_id" defaultValue={links.protocolId ?? ""} maxLength={36} autoComplete="off" /></div>
        </>}
      </div>
    </details>
  </div>;
}

/** Personal reminder, also available from an application. */
export function TaskQuickAdd({ applicationId, saleId, back, initialOpen = false, stores }: { applicationId?: string; saleId?: string; back: string; initialOpen?: boolean; stores?: StoreOption[] }) {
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
        <TaskFields prefix={id} stores={stores} />
        <div className="task-form-actions"><TaskSubmitButton pendingLabel="Salvando…"><Save size={16} aria-hidden="true" /> Salvar lembrete</TaskSubmitButton>
          <button className="button-secondary" type="button" onClick={close}>Cancelar</button>
        </div>
      </form>
    </div>
  </div>;
}
