"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";

/** Navigation shape shared by the operator and store shells. */
export type ErpNavItem = { href: string; label: string; icon: ReactNode; tabs: { href: string; description?: string }[] };
export type ErpNavGroup = { label: string; items: ErpNavItem[] };

export const matchesPath = (pathname: string, href: string, root: string) =>
  pathname === href || (href !== root && pathname.startsWith(`${href}/`));

const countPaths = (item: ErpNavItem) => item.tabs[0]?.href === "/operador/caixa" ? ["/operador/caixa"] : item.tabs.map((tab) => tab.href);

/**
 * Module bar: a group with one item, or a group listed in `flat`, shows its items as direct links;
 * any other group opens a menu with each item and its description.
 */
export function ErpModules({ groups, pathname, root, badge, groupIcon, flat = [] }: {
  groups: ErpNavGroup[];
  pathname: string;
  root: string;
  badge: (paths: string[]) => ReactNode;
  groupIcon?: (group: ErpNavGroup) => ReactNode;
  flat?: string[];
}) {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    // Close an open module menu on any click outside of it.
    const close = (event: MouseEvent) => bar.current?.querySelectorAll("details[open]").forEach((menu) => { if (!menu.contains(event.target as Node)) menu.removeAttribute("open"); });
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  const isActive = (item: ErpNavItem) => item.tabs.some((tab) => matchesPath(pathname, tab.href, root));
  const link = (item: ErpNavItem, label = item.label, icon = item.icon) => <Link key={item.href} href={item.href} className="erp-module" aria-current={isActive(item) ? "page" : undefined}>
    {icon}<span>{label}</span>{badge(countPaths(item))}
  </Link>;

  return <nav ref={bar} className="erp-modules" aria-label="Módulos">
    {groups.map((group) => {
      if (flat.includes(group.label)) return group.items.map((item) => link(item));
      if (group.items.length === 1) return link(group.items[0], group.label === group.items[0].label ? undefined : group.items[0].label, groupIcon?.(group) ?? group.items[0].icon);
      const active = group.items.some(isActive);
      return <details key={`${group.label}:${pathname}`} className="erp-module-menu">
        <summary className="erp-module" aria-current={active ? "page" : undefined}>{groupIcon?.(group) ?? group.items[0]?.icon}<span>{group.label}</span><ChevronDown size={13} aria-hidden="true" /></summary>
        <div className="erp-menu">{group.items.map((item) => <Link key={item.href} href={item.href} aria-current={isActive(item) ? "page" : undefined}>
          <span className="erp-menu-icon">{item.icon}</span>
          <span className="erp-menu-text"><strong>{item.label}</strong><small>{item.tabs[0]?.description}</small></span>
          {badge(countPaths(item))}
        </Link>)}</div>
      </details>;
    })}
  </nav>;
}

type OpenDocument = { href: string; label: string };
const readDocuments = (key: string): OpenDocument[] => {
  try { const value = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(value) ? value.filter((item) => typeof item?.href === "string" && typeof item?.label === "string").slice(0, 8) : []; }
  catch { return []; }
};

/** Recently opened screens as closable tabs, kept per browser (a convenience, not shared state). */
export function OpenDocuments({ pathname, fallbackLabel, storageKey }: { pathname: string; fallbackLabel?: string; storageKey: string }) {
  const [documents, setDocuments] = useState<OpenDocument[]>([]);
  useEffect(() => {
    // The page title is read after it renders; detail pages are named by their own heading.
    const frame = requestAnimationFrame(() => {
      // Decorative parts of the heading (e.g. avatar initials) are aria-hidden and stay out of the tab label.
      const title = document.querySelector("#conteudo h1")?.cloneNode(true) as HTMLElement | undefined;
      title?.querySelectorAll("[aria-hidden='true']").forEach((part) => part.remove());
      const heading = title?.textContent?.trim();
      // Settings pages share one heading; the open section ("Equipe e acessos") names the tab instead.
      const section = [...document.querySelectorAll<HTMLElement>("#conteudo nav[class*='settings'] a[aria-current='page'] > *, #conteudo nav[class*='settings'] a[aria-current='page']")]
        .map((node) => [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent).join("").trim()).find(Boolean);
      const label = ((section && section !== heading ? section : heading) || fallbackLabel || "Tela").slice(0, 48);
      // Creation screens (…/nova, …/novo) start with the cursor in the first empty field when a mouse and keyboard are used.
      if (/\/nov[ao]$/.test(pathname) && matchMedia("(min-width: 851px) and (pointer: fine)").matches && document.activeElement === document.body) {
        [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement>("#conteudo form :is(input:not([type=hidden], [type=checkbox], [type=radio], [type=file], [type=search]), select)")]
          .find((field) => field.offsetParent && !field.disabled && !field.hasAttribute("readonly") && !field.value)?.focus();
      }
      const next = [{ href: pathname, label }, ...readDocuments(storageKey).filter((item) => item.href !== pathname)].slice(0, 8);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Private mode keeps the tabs for this page only. */ }
      setDocuments(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, fallbackLabel, storageKey]);
  const close = (href: string) => {
    const next = documents.filter((item) => item.href !== href);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* ignore */ }
    setDocuments(next);
  };
  if (documents.length < 2) return null;
  return <nav className="erp-docs" aria-label="Telas abertas">
    {documents.map((item) => <span key={item.href} className="erp-doc" data-current={item.href === pathname || undefined}>
      <Link href={item.href} aria-current={item.href === pathname ? "page" : undefined}>{item.label}</Link>
      {item.href !== pathname && <button type="button" aria-label={`Fechar ${item.label}`} onClick={() => close(item.href)}><X size={12} aria-hidden="true" /></button>}
    </span>)}
  </nav>;
}

/** ERP status bar: where you are, who you are and the base date. */
export function ErpStatus({ trail, company, user, area }: { trail: string[]; company: string; user: string; area: string }) {
  return <footer className="erp-status">
    <span className="erp-trail" aria-label="Você está em">{trail.join(" › ")}</span>
    <span>Empresa: {company}</span>
    <span>Usuário: {user}</span>
    {/* The date is read on each side; a midnight crossing between server and browser is harmless. */}
    <span suppressHydrationWarning>Data base: {new Date().toLocaleDateString("pt-BR")}</span>
    <span>{area}</span>
  </footer>;
}
