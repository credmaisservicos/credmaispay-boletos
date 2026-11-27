"use client";

import { useSearchParams } from "next/navigation";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { useConfirmation } from "@/components/confirmation-dialog";
import { SettingsSubmitButton } from "@/components/operator/settings-form";

const shown = (value: string | boolean) => typeof value === "boolean" ? (value ? "ligado" : "desligado") : value.trim() || "vazio";

/** Save button for settings that move money: lists what changed and asks for confirmation before the form is sent. */
export function ImpactSubmit({ fields, impact, onClick, ...props }: ComponentProps<typeof SettingsSubmitButton> & { fields: Record<string, string>; impact: string }) {
  const { ask, dialog } = useConfirmation();
  const confirmChange = (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    const button = event.currentTarget;
    const form = button.form;
    if (!form || event.defaultPrevented) return;
    const lines = Object.entries(fields).flatMap(([name, label]) => {
      const element = form.elements.namedItem(name);
      if (element instanceof HTMLSelectElement) {
        const before = [...element.options].find((option) => option.defaultSelected) ?? element.options[0];
        const current = element.selectedOptions[0];
        return current === before ? [] : [`${label}: ${shown(before?.text ?? "")} → ${shown(current?.text ?? "")}`];
      }
      if (!(element instanceof HTMLInputElement)) return [];
      const checkbox = element.type === "checkbox";
      const before = checkbox ? element.defaultChecked : element.defaultValue;
      const now = checkbox ? element.checked : element.value;
      return before === now ? [] : [`${label}: ${shown(before)} → ${shown(now)}`];
    });
    if (!lines.length || (!form.noValidate && !button.formNoValidate && !form.reportValidity())) return;
    event.preventDefault();
    ask({ title: "Confirmar a mudança?", detail: <><p>{impact}</p><ul className="mt-2 list-disc pl-5">{lines.map((line) => <li key={line}>{line}</li>)}</ul></>, label: "Confirmar e enviar", onConfirm: () => form.requestSubmit(button) });
  };
  return <><SettingsSubmitButton {...props} onClick={confirmChange} />{dialog}</>;
}

/** Submit button that asks first (undo from the history). */
export function ConfirmButton({ message, children, className }: { message: string; children: ReactNode; className?: string }) {
  const { ask, dialog } = useConfirmation();
  const confirm = (event: MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    const form = button.form;
    if (!form || event.defaultPrevented || (!form.noValidate && !button.formNoValidate && !form.reportValidity())) return;
    event.preventDefault();
    ask({ title: "Confirmar alteração?", detail: <p className="whitespace-pre-line">{message}</p>, label: "Confirmar", onConfirm: () => form.requestSubmit(button) });
  };
  return <><button type="submit" className={className} onClick={confirm}>{children}</button>{dialog}</>;
}

/** Fills the form with the standard values for review; nothing is saved until the person saves. */
export function RestoreDefaults({ values }: { values: Record<string, string | boolean> }) {
  const restore = (event: MouseEvent<HTMLButtonElement>) => {
    const form = event.currentTarget.form;
    if (!form) return;
    for (const [name, value] of Object.entries(values)) {
      const element = form.elements.namedItem(name);
      if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) continue;
      if (element instanceof HTMLInputElement && element.type === "checkbox") { if (element.checked !== value) element.click(); continue; }
      element.value = String(value);
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };
  return <button type="button" className="button-secondary" onClick={restore}><RotateCcw size={14} aria-hidden="true" /> Restaurar padrão</button>;
}

/** Result of an undo, read from the address the action redirects to. */
export function UndoFlash() {
  const params = useSearchParams();
  if (params.get("desfeito")) return <div className="info-banner" role="status">Mudança desfeita. Os valores anteriores voltaram a valer.</div>;
  if (params.get("erro") === "desfazer") return <div className="form-error" role="alert">Não foi possível desfazer. A configuração mudou de novo depois desse registro ou o valor anterior não é mais aceito. Ajuste pelo formulário.</div>;
  return null;
}
