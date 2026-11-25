"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { AlarmClock, ArrowUpRight, Check, CircleCheck, Pencil, RotateCcw, Save, Trash2 } from "lucide-react";
import { updateTask } from "@/app/actions/operator-edits";
import { deleteTask, setTaskDone } from "@/app/actions/operator-tools";
import { TaskFields, TaskSubmitButton, type StoreOption } from "./task-quick-add";
import { taskProtocolHref } from "@/lib/operator/task-queue.mjs";
import { REPEAT_RULES, isRepeatRule } from "@/lib/operator/task-repeat";

export type ReminderCardData = {
  id: string; title: string; due_at: string; application_id: string | null; done_at: string | null; updated_at: string;
  dueLocal: string; dueLabel: string; doneLabel: string | null; overdue: boolean; customer_request_id?:string|null;aftersale_event_id?:string|null;
  repeat_rule?: string | null; store_id?: string | null; customerHref?: string | null;
};

export function TaskCard({ task, stores }: { task: ReminderCardData; stores?: StoreOption[] }) {
  const [panel, setPanel] = useState<"edit" | "delete" | null>(null);
  const id = useId();
  const editTrigger = useRef<HTMLButtonElement>(null);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    const trigger = (panel === "edit" ? editTrigger : deleteTrigger).current;
    const menu = trigger?.closest("details");
    (menu?.open ? trigger : menu?.querySelector("summary"))?.focus();
    setPanel(null);
  };
  return <li id={`lembrete-${task.id}`} className={`reminder-card${task.overdue ? " is-due" : ""}`}>
    <div className="reminder-card-heading">
      <span className="reminder-icon">{task.done_at ? <CircleCheck size={20} aria-hidden="true" /> : <AlarmClock size={20} aria-hidden="true" />}</span>
      <div className="reminder-copy"><h3>{task.title}</h3><p>
        {task.done_at ? <>Concluído em <time dateTime={task.done_at}>{task.doneLabel}</time></> : <>Agendado para <time dateTime={task.due_at}>{task.dueLabel}</time></>}
      </p>{task.repeat_rule && isRepeatRule(task.repeat_rule) && <p>{REPEAT_RULES[task.repeat_rule]}</p>}</div>
      <span className={`status-pill ${task.done_at ? "status-approved" : task.overdue ? "status-pending" : "status-info"}`}>
        {task.done_at ? "Concluído" : task.overdue ? "Vencido" : "Agendado"}
      </span>
    </div>
    <div className="reminder-actions" role="group" aria-label={`Ações do lembrete: ${task.title}`}>
      <form action={setTaskDone}>
        <input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><input type="hidden" name="done" value={task.done_at ? "false" : "true"} />
        <TaskSubmitButton className={task.done_at ? "button-secondary" : "button-primary"} pendingLabel={task.done_at ? "Reabrindo…" : "Concluindo…"}>
          {task.done_at ? <><RotateCcw size={16} aria-hidden="true" /> Reabrir</> : <><Check size={16} aria-hidden="true" /> Concluir</>}
        </TaskSubmitButton>
      </form>
      <details className="task-more">
        <summary className="disclosure-button">Mais ações</summary>
        <div className="task-more-actions">
          {!task.done_at && <button ref={editTrigger} className="button-secondary" type="button" aria-expanded={panel === "edit"} aria-controls={`${id}-edit`} onClick={() => setPanel(panel === "edit" ? null : "edit")}><Pencil size={15} aria-hidden="true" /> Editar</button>}
          {!task.done_at && <form action={updateTask}>
            <input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} />
            <TaskSubmitButton className="button-secondary" pendingLabel="Adiando…" name="snooze" value="1h"><AlarmClock size={15} aria-hidden="true" /> +1 h</TaskSubmitButton>
            <TaskSubmitButton className="button-secondary" pendingLabel="Adiando…" name="snooze" value="amanha">Amanhã 9h</TaskSubmitButton>
          </form>}
          {task.store_id && <Link className="button-secondary" href={`/operador/lojas/${task.store_id}`}>Abrir loja</Link>}
          {task.customerHref && <Link className="button-secondary" href={task.customerHref}>Abrir cliente</Link>}
          {task.application_id && <Link className="button-secondary" href={`/operador/solicitacoes/${task.application_id}`}><ArrowUpRight size={16} aria-hidden="true" /> Ver solicitação</Link>}
          {taskProtocolHref(task) && <Link className="button-secondary" href={taskProtocolHref(task)!}>Abrir protocolo</Link>}
          <button ref={deleteTrigger} className="button-secondary task-delete-trigger" type="button" aria-expanded={panel === "delete"} aria-controls={`${id}-delete`} onClick={() => setPanel(panel === "delete" ? null : "delete")}><Trash2 size={15} aria-hidden="true" /> Excluir</button>
        </div>
      </details>
    </div>
    {!task.done_at && <div id={`${id}-edit`} className="task-inline-panel" hidden={panel !== "edit"} onKeyDown={event => { if (event.key === "Escape") close(); }}>
      <h4>Editar lembrete</h4>
      <form action={updateTask} className="task-form">
        <input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} />
        <TaskFields prefix={id} title={task.title} due={task.dueLocal} stores={stores} editing links={{ repeat: task.repeat_rule, storeId: task.store_id, protocolType: task.customer_request_id ? "atendimento" : task.aftersale_event_id ? "pos-venda" : "", protocolId: task.customer_request_id ?? task.aftersale_event_id ?? "" }} />
        <div className="task-form-actions"><TaskSubmitButton pendingLabel="Salvando…"><Save size={16} aria-hidden="true" /> Salvar alterações</TaskSubmitButton><button type="button" className="button-secondary" onClick={close}>Cancelar</button></div>
      </form>
    </div>}
    <div id={`${id}-delete`} className="task-inline-panel task-delete-panel" hidden={panel !== "delete"} onKeyDown={event => { if (event.key === "Escape") close(); }}>
      <h4>Excluir este lembrete?</h4><p>Ele será removido da sua lista e da caixa de entrada.</p>
      <form action={deleteTask} className="task-form">
        <input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.updated_at} /><input type="hidden" name="filtro" value={task.done_at ? "feitas" : "abertas"} />
        <label className="task-confirm"><input type="checkbox" required /> Confirmo a exclusão deste lembrete</label>
        <div className="task-form-actions"><TaskSubmitButton className="button-secondary button-danger" pendingLabel="Excluindo…"><Trash2 size={15} aria-hidden="true" /> Excluir lembrete</TaskSubmitButton><button type="button" className="button-secondary" onClick={close}>Cancelar</button></div>
      </form>
    </div>
  </li>;
}
