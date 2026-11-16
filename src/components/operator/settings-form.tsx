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
    setRecovery(null);
  };
  return <form {...props} ref={ref} data-settings-dirty={dirty ? "true" : undefined}
    onChange={() => {
      if (!ref.current) return;
      const value = formValues(ref.current);
      const changed = value !== initial.current;
      setDirty(changed);
      setRecovery(null);
      if (changed) drafts.set(draftKey, value); else drafts.delete(draftKey);
    }}
    onReset={() => {
      setDirty(false);
      setRecovery(null);
      drafts.delete(draftKey);
      queueMicrotask(() => { if (ref.current) initial.current = formValues(ref.current); });
    }}>
    {recovery && <div className="settings-dirty-note settings-draft-recovery" role="status"><span>Há uma edição não salva nesta aba. Você pode recuperá-la e revisar antes de salvar.</span><div><button type="button" className="button-secondary" onClick={recover}>Recuperar edição</button><button type="button" className="button-secondary" onClick={() => { if (window.confirm("Descartar esta edição não salva? Não será possível recuperá-la.")) { drafts.delete(draftKey); setRecovery(null); } }}>Descartar rascunho</button></div></div>}
    {dirty && <p className="settings-dirty-note" role="status">Há alterações não salvas neste formulário.</p>}
    {children}
  </form>;
}

export function SettingsSubmitButton({ children, pendingLabel = "Salvando…", disabled, ...props }: ComponentProps<"button"> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return <button {...props} type="submit" data-settings-submit="" disabled={pending || disabled} aria-busy={pending}>
    {pending ? <><LoaderCircle size={14} className="settings-saving-icon" aria-hidden="true" /><span role="status">{pendingLabel}</span></> : children}
  </button>;
}

/** Same navigation warning used by application forms, scoped to settings forms. */
export function SettingsFormsGuard({ children, owner }: { children: ReactNode; owner: string }) {
  const pathname = usePathname();
  useEffect(() => {
    let submitting = false;
    let restoringHistory = false;
    let previousUrl = location.href;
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
    const onNavigate = (event: Event) => {
      const traversal = event as Event & { navigationType?: string; hashChange?: boolean };
      if (submitting || event.defaultPrevented || !event.cancelable || traversal.navigationType !== "traverse" || traversal.hashChange || !dirtyForms().length) return;
      if (!window.confirm("Sair sem salvar? As alterações deste formulário serão perdidas.")) event.preventDefault();
    };
    const onPopState = () => {
      const currentUrl = new URL(location.href);
      const lastUrl = new URL(previousUrl);
      previousUrl = currentUrl.href;
      if (restoringHistory) { restoringHistory = false; return; }
      if (lastUrl.pathname === currentUrl.pathname && lastUrl.search === currentUrl.search) return;
      if (submitting || !dirtyForms().length || window.confirm("Sair sem salvar? As alterações deste formulário serão perdidas.")) return;
      restoringHistory = true;
      window.history.go(1);
    };
    window.addEventListener("beforeunload", beforeUnload);
    // Use cancelable navigate events where available and popstate as the older-browser fallback.
    if (navigation) navigation.addEventListener("navigate", onNavigate);
    else window.addEventListener("popstate", onPopState);
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    document.addEventListener("input", onInput);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      if (navigation) navigation.removeEventListener("navigate", onNavigate);
      else window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("input", onInput);
    };
  }, [pathname]);
  return <DraftOwner value={owner}><div className="settings-content">{children}</div></DraftOwner>;
}
