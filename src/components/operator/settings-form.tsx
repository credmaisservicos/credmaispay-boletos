"use client";

import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useFormStatus } from "react-dom";
import { LoaderCircle } from "lucide-react";
import { settingsDrafts as drafts } from "@/lib/operator/settings-drafts";

function formValues(form: HTMLFormElement) {
  return JSON.stringify([...new FormData(form)].filter(([name]) => !name.startsWith("$ACTION_")));
}

const DraftOwner = createContext("");

/** Number of fields whose value differs from the snapshot (multi-value fields count once). */
function changedFields(form: HTMLFormElement, snapshot: string) {
  const group = (pairs: [string, string][]) => { const map = new Map<string, string[]>(); for (const [name, value] of pairs) map.set(name, [...(map.get(name) ?? []), value]); return map; };
  const before = group(snapshot ? JSON.parse(snapshot) : []), after = group(JSON.parse(formValues(form)));
  return [...new Set([...before.keys(), ...after.keys()])].filter((name) => JSON.stringify(before.get(name) ?? []) !== JSON.stringify(after.get(name) ?? [])).length;
}

function restoreFormValues(form: HTMLFormElement, snapshot: string) {
  const values = new Map<string, string[]>();
  for (const [name, value] of JSON.parse(snapshot) as [string, string][]) values.set(name, [...(values.get(name) ?? []), value]);
  for (const element of form.elements) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) || element.name.startsWith("$ACTION_") || !element.name) continue;
    if (element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio")) element.checked = (values.get(element.name) ?? []).includes(element.value);
    else element.value = values.get(element.name)?.[0] ?? "";
  }
  form.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Keep each form independent, including the two forms on the consultations page. */
export function SettingsForm({ children, formKey, ...props }: ComponentProps<"form"> & { formKey: string }) {
  const owner = useContext(DraftOwner);
  const pathname = usePathname();
  const draftKey = `${owner}:${pathname}:${formKey}`;
  const ref = useRef<HTMLFormElement>(null);
  const initial = useRef("");
  const [dirty, setDirty] = useState(false);
  const [changes, setChanges] = useState(0);
  const [recovery, setRecovery] = useState<string | null>(null);
  useEffect(() => {
    let mounted = true;
    if (ref.current) initial.current = formValues(ref.current);
    const saved = drafts.get(draftKey);
    if (saved && saved !== initial.current) queueMicrotask(() => { if (mounted) setRecovery(saved); });
    return () => { mounted = false; };
  }, [draftKey]);
  const recover = () => {
    if (!ref.current || !recovery) return;
    restoreFormValues(ref.current, recovery);
    setDirty(formValues(ref.current) !== initial.current);
    setChanges(changedFields(ref.current, initial.current));
    setRecovery(null);
  };
  return <form {...props} ref={ref} data-settings-dirty={dirty ? "true" : undefined}
    onChange={() => {
      if (!ref.current) return;
      const value = formValues(ref.current);
      const changed = value !== initial.current;
      setDirty(changed);
      setChanges(changed ? Math.max(1, changedFields(ref.current, initial.current)) : 0);
      setRecovery(null);
      if (changed) drafts.set(draftKey, value); else drafts.delete(draftKey);
    }}
    onReset={() => {
      setDirty(false);
      setChanges(0);
      setRecovery(null);
      drafts.delete(draftKey);
      queueMicrotask(() => { if (ref.current) initial.current = formValues(ref.current); });
    }}>
    {recovery && <div className="settings-dirty-note settings-draft-recovery" role="status"><span>Há uma edição não salva nesta aba. Você pode recuperá-la e revisar antes de salvar.</span><div><button type="button" className="button-secondary" onClick={recover}>Recuperar edição</button><button type="button" className="button-secondary" onClick={() => { if (window.confirm("Descartar esta edição não salva? Não será possível recuperá-la.")) { drafts.delete(draftKey); setRecovery(null); } }}>Descartar rascunho</button></div></div>}
    {children}
    {dirty && <div className="settings-savebar" role="status">
      <span>{changes === 1 ? "1 alteração não salva" : `${changes} alterações não salvas`}</span>
      <div>
        <button type="reset" className="button-secondary">Descartar</button>
        {/* Clicks the form's own button, so its confirmation (impact, second approval) still runs. */}
        <button type="button" className="button-primary" onClick={() => ref.current?.querySelector<HTMLButtonElement>("button[type=submit]:not(.settings-savebar button), button:not([type]):not(.settings-savebar button)")?.click()}>Salvar</button>
      </div>
    </div>}
  </form>;
}

export function SettingsSubmitButton({ children, pendingLabel = "Salvando…", disabled, ...props }: ComponentProps<"button"> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  const ref = useRef<HTMLButtonElement>(null);
  const wasPending = useRef(false);
  useEffect(() => {
    if (pending) { wasPending.current = true; return; }
    if (!wasPending.current) return;
    wasPending.current = false;
    ref.current?.dispatchEvent(new Event("settings-action-settled", { bubbles: true }));
  }, [pending]);
  return <button {...props} ref={ref} type="submit" data-settings-submit="" disabled={pending || disabled} aria-busy={pending}>
    {pending ? <><LoaderCircle size={14} className="settings-saving-icon" aria-hidden="true" /><span role="status">{pendingLabel}</span></> : children}
  </button>;
}

/** Same navigation warning used by application forms, scoped to settings forms. */
export function SettingsFormsGuard({ children, owner }: { children: ReactNode; owner: string }) {
  const pathname = usePathname();
  useEffect(() => {
    let submitting = false;
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    const dirtyForms = () => [...document.querySelectorAll<HTMLFormElement>('form[data-settings-dirty="true"]')];
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (submitting || !dirtyForms().length) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      if (!dirtyForms().length || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const next = new URL(link.href, location.href);
      if (next.origin !== location.origin || (next.pathname === location.pathname && next.search === location.search)) return;
      if (!window.confirm("Sair sem salvar? As alterações deste formulário serão perdidas.")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onSubmit = (event: SubmitEvent) => {
      if (event.defaultPrevented) return;
      if (dirtyForms().some((form) => form !== event.target) && !window.confirm("Há alterações não salvas em outro formulário. Continuar vai descartá-las. Deseja continuar?")) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      submitting = true;
    };
    const onInput = () => { submitting = false; };
    const onActionSettled = () => { submitting = false; };
    const onNavigate = (event: Event) => {
      const traversal = event as Event & { navigationType?: string; hashChange?: boolean };
      if (submitting || event.defaultPrevented || !event.cancelable || traversal.navigationType !== "traverse" || traversal.hashChange || !dirtyForms().length) return;
      if (!window.confirm("Sair sem salvar? As alterações deste formulário serão perdidas.")) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    // `popstate` cannot cancel traversal and does not reveal Back versus Forward. Drafts stay in the tab's module map and are offered when the operator returns.
    if (navigation) navigation.addEventListener("navigate", onNavigate);
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    document.addEventListener("input", onInput);
    document.addEventListener("settings-action-settled", onActionSettled);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      if (navigation) navigation.removeEventListener("navigate", onNavigate);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("input", onInput);
      document.removeEventListener("settings-action-settled", onActionSettled);
    };
  }, [pathname]);
  return <DraftOwner value={owner}><div className="settings-content">{children}</div></DraftOwner>;
}
