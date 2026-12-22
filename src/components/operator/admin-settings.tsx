"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { LoaderCircle, RotateCcw } from "lucide-react";
import { settingsDrafts } from "@/lib/operator/settings-drafts";
import { SETTINGS_GROUPS, SETTINGS_SECTIONS, settingsHref } from "@/app/operador/configuracoes/sections";

const SettingsOwner = createContext("operator");
const SETTINGS_SUBMISSION_KEY = "admin-settings-submission";

export function AdminSettingsFormsGuard({ children, owner, canAdmin = true }: { children: ReactNode; owner: string; canAdmin?: boolean }) {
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
      if (!window.confirm("Sair sem salvar as alterações deste formulário?")) { event.preventDefault(); event.stopPropagation(); }
    };
    const onSubmit = (event: SubmitEvent) => {
      if (event.defaultPrevented) return;
      if (dirtyForms().some((form) => form !== event.target) && !window.confirm("Há alterações não salvas em outro formulário. Continuar vai descartá-las. Deseja continuar?")) {
        event.preventDefault(); event.stopPropagation(); return;
      }
      submitting = true;
    };
    const settled = () => { submitting = false; };
    const onNavigate = (event: Event) => {
      const traversal = event as Event & { navigationType?: string; hashChange?: boolean };
      if (submitting || event.defaultPrevented || !event.cancelable || traversal.navigationType !== "traverse" || traversal.hashChange || !dirtyForms().length) return;
      if (!window.confirm("Sair sem salvar as alterações deste formulário?")) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    if (navigation) navigation.addEventListener("navigate", onNavigate);
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    document.addEventListener("input", settled);
    document.addEventListener("admin-settings-settled", settled);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      if (navigation) navigation.removeEventListener("navigate", onNavigate);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("input", settled);
      document.removeEventListener("admin-settings-settled", settled);
    };
  }, [pathname]);

  const sections = canAdmin ? SETTINGS_SECTIONS : SETTINGS_SECTIONS.filter((section) => section.slug === "feriados");
  // The settings home already lists every section as cards; the side list only helps inside a section.
  const home = pathname === "/operador/configuracoes";
  return <SettingsOwner.Provider value={owner}><div className={home ? "a2-settings-frame is-home" : "a2-settings-frame"}>
    {canAdmin && !home && <nav className="a2-settings-nav" aria-label="Configurações">
      <Link className="a2-settings-home" href="/operador/configuracoes">Configurações</Link>
      {SETTINGS_GROUPS.map((group) => {
        const items = sections.filter((section) => section.group === group.label);
        if (!items.length) return null;
        return <section key={group.label} aria-label={group.label}>
          <h2>{group.label}</h2>
          {items.map((item) => <Link key={item.slug} href={settingsHref(item.slug)} aria-current={pathname === settingsHref(item.slug) ? "page" : undefined}>{item.label}</Link>)}
        </section>;
      })}
    </nav>}
    <div className="a2-settings-content">{children}</div>
  </div></SettingsOwner.Provider>;
}

function values(form: HTMLFormElement) {
  return JSON.stringify([...new FormData(form)].filter(([name]) => !name.startsWith("$ACTION_")));
}

function restoreValues(form: HTMLFormElement, snapshot: string) {
  const grouped = new Map<string, string[]>();
  for (const [name, value] of JSON.parse(snapshot) as [string, string][]) grouped.set(name, [...(grouped.get(name) ?? []), value]);
  for (const element of form.elements) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) || !element.name || element.name.startsWith("$ACTION_")) continue;
    if (element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type)) element.checked = (grouped.get(element.name) ?? []).includes(element.value);
    else element.value = grouped.get(element.name)?.[0] ?? "";
  }
  form.dispatchEvent(new Event("input", { bubbles: true }));
  form.dispatchEvent(new Event("change", { bubbles: true }));
}

function SaveAction({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  const wasPending = useRef(false);
  useEffect(() => {
    if (pending) { wasPending.current = true; return; }
    if (!wasPending.current) return;
    wasPending.current = false;
    document.dispatchEvent(new Event("admin-settings-settled"));
  }, [pending]);
  return <button className="a2-button is-primary" type="submit" disabled={pending} aria-busy={pending}>
    {pending ? <><LoaderCircle size={15} className="a2-spin" aria-hidden="true" /> Salvando…</> : children}
  </button>;
}

export function AdminSettingsForm({ children, formKey, ...props }: ComponentProps<"form"> & { formKey: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const owner = useContext(SettingsOwner);
  const key = `${owner}:${pathname}:${formKey}`;
  const formRef = useRef<HTMLFormElement>(null);
  const initial = useRef("");
  const [dirty, setDirty] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);

  useEffect(() => {
    if (!formRef.current) return;
    initial.current = values(formRef.current);
    let submittedKey: string | null = null;
    try { submittedKey = window.sessionStorage.getItem(SETTINGS_SUBMISSION_KEY); } catch { /* storage blocked */ }
    if (submittedKey === key) {
      try { window.sessionStorage.removeItem(SETTINGS_SUBMISSION_KEY); } catch { /* storage blocked */ }
      const result = new URLSearchParams(query);
      const saved = !result.has("erro") && [...result.values()].includes("1");
      if (saved) {
        settingsDrafts.delete(key);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- The save redirect invalidates the draft banner and dirty state.
        setDraft(null);
        setDirty(false);
        return;
      }
    }
    const stored = settingsDrafts.get(key);
    if (stored && stored !== initial.current) setDraft(stored);
  }, [key, query]);

  return <form {...props} ref={formRef} data-settings-dirty={dirty ? "true" : undefined}
    onSubmitCapture={() => { try { window.sessionStorage.setItem(SETTINGS_SUBMISSION_KEY, key); } catch { /* storage blocked */ } }}
    onChange={() => {
      if (!formRef.current) return;
      const snapshot = values(formRef.current);
      const changed = snapshot !== initial.current;
      setDirty(changed);
      setDraft(null);
      if (changed) settingsDrafts.set(key, snapshot); else settingsDrafts.delete(key);
    }}
    onReset={() => { setDirty(false); setDraft(null); settingsDrafts.delete(key); }}>
    {draft && <div className="a2-settings-draft" role="status"><span>Há uma edição não salva nesta aba.</span><button type="button" className="a2-button is-secondary" onClick={() => { if (formRef.current) { restoreValues(formRef.current, draft); setDirty(values(formRef.current) !== initial.current); } setDraft(null); }}>Recuperar</button><button type="button" className="a2-button is-quiet" onClick={() => { settingsDrafts.delete(key); setDraft(null); }}>Descartar rascunho</button></div>}
    {children}
    {dirty && <div className="a2-settings-savebar" role="status"><span>Alterações não salvas</span><div><button type="reset" className="a2-button is-secondary">Descartar</button><SaveAction>Salvar alterações</SaveAction></div></div>}
  </form>;
}

export function AdminImpactSubmit({ children, fields, impact }: { children: ReactNode; fields: Record<string, string>; impact: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" className="a2-button is-primary" disabled={pending} onClick={(event) => {
    const button = event.currentTarget;
    const form = button.form;
    if (!form || !form.reportValidity()) return;
    const changes = Object.entries(fields).flatMap(([name, label]) => {
      const field = form.elements.namedItem(name);
      if (field instanceof HTMLInputElement && field.type === "checkbox") return field.defaultChecked === field.checked ? [] : [`${label}: ${field.defaultChecked ? "ligado" : "desligado"} → ${field.checked ? "ligado" : "desligado"}`];
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) return field.defaultValue === field.value ? [] : [`${label}: ${field.defaultValue || "vazio"} → ${field.value || "vazio"}`];
      if (field instanceof HTMLSelectElement) { const before = [...field.options].find((option) => option.defaultSelected) ?? field.options[0]; return before?.value === field.value ? [] : [`${label}: ${before?.text || "vazio"} → ${field.selectedOptions[0]?.text || "vazio"}`]; }
      return [];
    });
    if (!changes.length) return;
    event.preventDefault();
    if (window.confirm(`${impact}\n\n${changes.join("\n")}`)) form.requestSubmit(button);
  }}>{pending ? <><LoaderCircle size={15} className="a2-spin" aria-hidden="true" /> Salvando…</> : children}</button>;
}

export function AdminRestoreDefaults({ values: defaults }: { values: Record<string, string | boolean> }) {
  return <button type="button" className="a2-button is-secondary" onClick={(event) => {
    const form = event.currentTarget.form;
    if (!form) return;
    for (const [name, value] of Object.entries(defaults)) {
      const field = form.elements.namedItem(name);
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) continue;
      if (field instanceof HTMLInputElement && field.type === "checkbox") { if (field.checked !== value) field.click(); }
      else { field.value = String(value); field.dispatchEvent(new Event("input", { bubbles: true })); field.dispatchEvent(new Event("change", { bubbles: true })); }
    }
  }}><RotateCcw size={14} aria-hidden="true" /> Restaurar padrão</button>;
}
