"use client";

import { useRef, useTransition, type DragEvent, type ReactNode } from "react";
import { moveQueueTask } from "@/app/actions/operator-task-queue";

// Column -> move understood by the action. "late" and "done" are not drop targets.
const MOVE_OF_COLUMN: Record<string, string> = { today: "hoje", week: "amanha", later: "mais" };

/**
 * Drag-and-drop for the board (native HTML5). Cards carry data-task-id and data-version, columns data-column.
 * Dropping calls the same action as the "+1 dia" / "Segunda" buttons, which stay as the keyboard alternative.
 */
export function QueueDnd({ fields, className, children }: { fields: Record<string, string>; className: string; children: ReactNode }) {
  const dragged = useRef<{ id: string; version: string; column: string } | null>(null);
  const [pending, start] = useTransition();
  const clear = (root: HTMLElement) => root.querySelectorAll("[data-over]").forEach(node => node.removeAttribute("data-over"));
  const columnOf = (event: DragEvent<HTMLElement>) => (event.target as HTMLElement).closest<HTMLElement>("[data-column]");

  return <div className={className} aria-busy={pending}
    onDragStart={event => {
      const card = (event.target as HTMLElement).closest<HTMLElement>("[data-task-id]");
      if (!card?.dataset.taskId || !card.dataset.version) return;
      dragged.current = { id: card.dataset.taskId, version: card.dataset.version, column: card.closest<HTMLElement>("[data-column]")?.dataset.column ?? "" };
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", card.dataset.taskId);
    }}
    onDragOver={event => {
      const column = columnOf(event);
      if (!dragged.current || !column?.dataset.column || !MOVE_OF_COLUMN[column.dataset.column] || column.dataset.column === dragged.current.column) return;
      event.preventDefault();
      clear(event.currentTarget);
      column.dataset.over = "1";
    }}
    onDragEnd={event => { dragged.current = null; clear(event.currentTarget); }}
    onDrop={event => {
      const column = columnOf(event), card = dragged.current;
      dragged.current = null;
      clear(event.currentTarget);
      const to = column?.dataset.column ? MOVE_OF_COLUMN[column.dataset.column] : undefined;
      if (!card || !to || column?.dataset.column === card.column) return;
      event.preventDefault();
      const form = new FormData();
      for (const [name, value] of Object.entries(fields)) form.set(name, value);
      form.set("id", card.id); form.set("version", card.version); form.set("to", to);
      start(() => moveQueueTask(form));
    }}>{children}</div>;
}
