"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, Command, Pin, Search } from "lucide-react";
import { sealSearchTerm } from "@/app/actions/search";
import { termForUrl } from "@/lib/ui/search-seal";

export type PaletteEntry = { href: string; label: string; group: string; moduleLabel?: string; description?: string };

const normalize = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Command palette (Ctrl/Cmd+K): jumps to a screen of the active panel or searches its records.
 * The native modal <dialog> traps focus, makes the page inert and closes on Esc; the list follows the
 * combobox pattern (arrow keys move the active option, Enter opens it).
 */
export function CommandPalette({ entries, area, pinned = [], recent = [], onTogglePin, label }: { entries: PaletteEntry[]; area: "store" | "operator"; pinned?: PaletteEntry[]; recent?: PaletteEntry[]; onTogglePin?: (href: string) => void; label?: string }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [sealFailed, setSealFailed] = useState(false);
  const listId = useId();

  const open = useCallback(() => { setQuery(""); setActive(0); setSealFailed(false); if (!dialog.current?.open) dialog.current?.showModal(); input.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") { event.preventDefault(); open(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const term = query.trim();
  const needle = normalize(term);
  const searchPath = area === "operator" ? "/operador/busca" : "/loja/busca";
  const searchLabel = area === "operator" ? "cliente, loja, protocolo ou venda" : "cliente, protocolo ou venda";
  const matches = entries.filter((entry) => normalize(`${entry.label} ${entry.group} ${entry.moduleLabel ?? ""} ${entry.description ?? ""}`).includes(needle));
  const featured = new Set(pinned.map((entry) => entry.href));
  const seen = new Set([...featured, ...recent.map((entry) => entry.href)]);
  const items = term ? matches.map((entry) => ({ ...entry, section: "" })) : [
    ...pinned.map((entry) => ({ ...entry, section: "Fixados" })),
    ...recent.map((entry) => ({ ...entry, section: "Recentes" })),
    ...matches.filter((entry) => !seen.has(entry.href)).map((entry) => ({ ...entry, section: "Telas" })),
  ];
  // The search entry is always last; it needs two characters, the same minimum as the search page.
  const options = [...items.map((entry) => ({ ...entry, key: `${entry.section}:${entry.href}` })), ...(term.length >= 2 ? [{ key: "busca", href: `${searchPath}?q=${encodeURIComponent(term)}`, label: `Buscar registros por “${term}”`, group: "Busca", section: "", description: "Veja clientes, propostas, vendas, boletos e antecipações disponíveis para seu perfil." }] : [])];
  const current = Math.min(active, Math.max(0, options.length - 1));
  const selected = entries.find((entry) => entry.href === options[current]?.href);
  const isPinned = selected ? featured.has(selected.href) : false;

  // A typed CPF/CNPJ goes to the search page sealed; the demo refuses the action and keeps the plain term (fictitious data).
  // A document that cannot be sealed keeps the palette open with an error; it never reaches the URL as text.
  const go = async (href: string, search?: string) => {
    const sealed = search ? await termForUrl(search, (term) => sealSearchTerm(term, area)) : null;
    if (sealed && "failed" in sealed) { setSealFailed(true); return; }
    dialog.current?.close();
    router.push(sealed && "ref" in sealed ? `${searchPath}?ref=${sealed.ref}` : href);
  };
  const choose = (option: (typeof options)[number]) => void go(option.href, option.key === "busca" ? term : undefined);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (options.length) setActive((current + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActive(event.key === "Home" ? 0 : options.length - 1);
    } else if (event.key === "Enter" && options[current]) {
      event.preventDefault();
      choose(options[current]);
    }
  };
  useEffect(() => { document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: "nearest" }); }, [current, listId]);

  return <>
    <button type="button" className="palette-trigger" onClick={open} aria-label="Ir para uma tela (Ctrl+K)" title="Ir para uma tela (Ctrl+K)" aria-haspopup="dialog">{label ? <><Search size={16} aria-hidden /><span>{label}</span></> : <Command size={16} aria-hidden />}<kbd aria-hidden>K</kbd></button>
    <dialog ref={dialog} className="command-palette" aria-label="Ir para uma tela" onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="command-palette-box">
        <div className="command-palette-field">
          <Search size={18} aria-hidden />
          <input ref={input} type="text" role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list" aria-activedescendant={options.length ? `${listId}-${current}` : undefined}
            aria-label={`Buscar tela, ${searchLabel}`} placeholder={`Buscar tela, ${searchLabel}`} value={query} maxLength={100}
            onChange={(event) => { setQuery(event.target.value); setActive(0); setSealFailed(false); }} onKeyDown={onKeyDown} />
          <kbd aria-hidden>Esc</kbd>
        </div>
        <ul id={listId} role="listbox" aria-label="Resultados" className="command-palette-list">
          {options.flatMap((option, index) => [
            ...(option.section && option.section !== options[index - 1]?.section ? [<li key={option.section} role="presentation" className="palette-section-label">{option.section}</li>] : []),
            <li key={option.key} id={`${listId}-${index}`} role="option" aria-selected={index === current} onMouseMove={() => setActive(index)} onClick={() => choose(option)}>
              <span><strong>{option.label}</strong><small>{option.description ?? option.group}</small></span><ArrowRight size={16} aria-hidden />
            </li>,
          ])}
        </ul>
        {onTogglePin && selected && <div className="command-palette-footer"><button type="button" className="button-secondary" aria-pressed={isPinned} onClick={() => onTogglePin(selected.href)}><Pin size={15} aria-hidden /> {isPinned ? "Desafixar" : "Fixar"} {selected.label}</button></div>}
        {sealFailed && <p className="command-palette-empty field-error" role="alert">Não foi possível proteger o documento na busca. Tente de novo.</p>}
        {!options.length && <p className="command-palette-empty" role="status">Nenhuma tela com esse nome. Digite pelo menos dois caracteres para buscar registros.</p>}
      </div>
    </dialog>
  </>;
}
