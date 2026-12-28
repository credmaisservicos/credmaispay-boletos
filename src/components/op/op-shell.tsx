"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, use, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { signOut } from "@/app/actions/auth";
import { submitSearch } from "@/app/actions/search";
import { hasPreviewBrowserMarker } from "@/lib/preview/policy.mjs";
import type { NavCounts } from "@/lib/nav-counts";
import type { ProtoNavGroup, ProtoNavItem } from "@/lib/operator/proto-nav";
import { Icon } from "./icon";

export type OpScreen = { href: string; label: string; group: string };
export type OpSiblings = { label: string; tabs: { href: string; label: string }[] };

const COLLAPSED_KEY = "cc-op-sidebar-collapsed";
/** Routes already rebuilt with the prototype markup. */
const PROTOTYPE_SCREENS = [
  "/operador/caixa",
  "/operador/fila",
  "/operador/cobranca-hoje",
  "/operador/vencidas",
  "/operador/cobrancas",
  "/operador/atendimentos",
  "/operador/financeiro",
  "/operador/vencidas",
  "/operador/contratos",
  "/operador/lojas",
];
const collapsedListeners = new Set<() => void>();
let collapsedMemory: boolean | null = null;
function readCollapsed() {
  if (collapsedMemory !== null) return collapsedMemory;
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}
function subscribeCollapsed(listener: () => void) {
  collapsedListeners.add(listener);
  return () => {
    collapsedListeners.delete(listener);
  };
}
function setCollapsed(value: boolean) {
  collapsedMemory = value;
  try {
    localStorage.setItem(COLLAPSED_KEY, value ? "1" : "0");
  } catch {
    /* kept for this page only */
  }
  collapsedListeners.forEach((listener) => listener());
}

const matches = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
const isActive = (pathname: string, item: ProtoNavItem) =>
  [item.href, ...(item.also ?? [])].some((href) => matches(pathname, href)) &&
  // A deeper entry wins: /operador/lojas/cadastros is not "Lojas".
  !(item.href === "/operador/lojas" && matches(pathname, "/operador/lojas/cadastros")) &&
  !(item.href === "/operador/financeiro" && matches(pathname, "/operador/financeiro/recebimentos")) &&
  !(item.href === "/operador/configuracoes" && /^\/operador\/configuracoes\/(integracoes|feriados)/.test(pathname));

function Count({ counts, item }: { counts: Promise<NavCounts>; item: ProtoNavItem }) {
  const values = use(counts);
  const total = (item.countPaths ?? []).reduce((sum, path) => sum + (values[path] ?? 0), 0);
  if (!total) return null;
  return <span className={`count${item.bad ? " bad" : item.hot ? " hot" : ""}`}>{total > 99 ? "99+" : total}</span>;
}

function NavItem({
  item,
  pathname,
  counts,
  onNavigate,
}: {
  item: ProtoNavItem;
  pathname: string;
  counts: Promise<NavCounts>;
  onNavigate: () => void;
}) {
  const active = isActive(pathname, item);
  return (
    <Link
      href={item.href}
      className={`nav-item${active ? " active" : ""}`}
      title={item.label}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
    >
      <Icon name={item.icon} />
      <span className="lbl">{item.label}</span>
      <Suspense fallback={null}>
        <Count counts={counts} item={item} />
      </Suspense>
    </Link>
  );
}

function BellCount({ unread }: { unread: Promise<number> }) {
  const value = use(unread);
  return value ? <span className="bell-count">{value > 99 ? "99+" : value}</span> : null;
}

type PaletteItem = { icon: string; title: string; sub: string; href?: string; search?: string };

export function OpShell({
  children,
  groups,
  ajustes,
  screens,
  siblings,
  counts,
  unread,
  userName,
  roleLabel,
}: {
  children: ReactNode;
  groups: ProtoNavGroup[];
  ajustes: ProtoNavItem[];
  screens: OpScreen[];
  siblings: OpSiblings[];
  counts: Promise<NavCounts>;
  unread: Promise<number>;
  userName: string;
  roleLabel: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const [ajustesOpen, setAjustesOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const paletteOrigin = useRef<HTMLElement | null>(null);
  const demo = useSyncExternalStore(
    () => () => undefined,
    () => hasPreviewBrowserMarker(document.cookie),
    () => false,
  );

  const allItems = useMemo(
    () => [
      ...groups.flatMap((group) => group.items.map((item) => ({ item, group: group.group }))),
      ...ajustes.map((item) => ({ item, group: "Ajustes" })),
    ],
    [groups, ajustes],
  );
  const current = allItems.find(({ item }) => isActive(pathname, item));
  const crumbGroup = current?.group ?? "Operação";
  // Screens already rebuilt from the prototype carry their own tabs, so the sibling bar stays out of them.
  // Only the tab pages themselves show the bar: a deeper page (a settings section, a store detail) is not "Visão geral".
  const sibling = PROTOTYPE_SCREENS.includes(pathname)
    ? undefined
    : siblings.find((entry) => entry.tabs.some((tab) => tab.href === pathname));
  const currentTab = sibling?.tabs.filter((tab) => matches(pathname, tab.href)).sort((a, b) => b.href.length - a.href.length)[0];
  const crumbLabel = current
    ? currentTab && currentTab.label !== current.item.label
      ? `${current.item.label} · ${currentTab.label}`
      : current.item.label
    : (screens.find((screen) => matches(pathname, screen.href))?.label ?? "Painel do Operador");
  const initials =
    userName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "OP";

  const paletteGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hit = (text: string) => !q || text.toLowerCase().includes(q);
    const seen = new Set<string>();
    const telas: PaletteItem[] = [
      ...allItems.map(({ item, group }) => ({ href: item.href, label: item.label, group, icon: item.icon })),
      ...screens.map((screen) => ({ ...screen, icon: "file" })),
    ]
      .filter((screen) => {
        if (seen.has(screen.href) || !hit(`${screen.label} ${screen.group}`)) return false;
        seen.add(screen.href);
        return true;
      })
      .slice(0, q ? 8 : 8)
      .map((screen) => ({ icon: screen.icon, title: screen.label, sub: `Tela · ${screen.group}`, href: screen.href }));
    const acoes: PaletteItem[] = (
      [
        { icon: "layers", title: "Analisar próxima ficha", sub: "Ação · abre o modo sequência", href: "/operador/analise" },
        { icon: "bolt", title: "Aprovar antecipações pendentes", sub: "Ação · vai para Antecipações", href: "/operador/repasses" },
        { icon: "phone", title: "Cobrar quem vence hoje", sub: "Ação · vai para Cobrança", href: "/operador/cobranca-hoje" },
        { icon: "star", title: "Conceder pré-aprovado", sub: "Ação · abre Pré-aprovados", href: "/operador/pre-aprovados" },
        { icon: "link", title: "Gerar link de cadastro de loja", sub: "Ação · abre Cadastros de lojas", href: "/operador/lojas/cadastros" },
      ] satisfies PaletteItem[]
    ).filter(
      (action) =>
        (hit(action.title) && screens.some((screen) => screen.href === action.href)) ||
        (hit(action.title) && action.href === "/operador/analise"),
    );
    const groupsOut: [string, PaletteItem[]][] = [];
    if (q.length >= 2)
      groupsOut.push([
        "Clientes, CPF, protocolos e lojas",
        [{ icon: "search", title: `Buscar “${query.trim()}”`, sub: "Procura em clientes, CPF, protocolos e lojas", search: query.trim() }],
      ]);
    if (telas.length) groupsOut.push(["Telas", telas]);
    if (acoes.length) groupsOut.push(["Ações", acoes]);
    return groupsOut;
  }, [query, allItems, screens]);
  const flat = paletteGroups.flatMap(([, items]) => items);

  const openPalette = (origin?: HTMLElement) => {
    paletteOrigin.current = origin ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setQuery("");
    setSelected(0);
    setPaletteOpen(true);
  };
  const closePalette = () => {
    setPaletteOpen(false);
    requestAnimationFrame(() => paletteOrigin.current?.focus());
  };
  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    setPaletteOpen(false);
    if (item.href) router.push(item.href);
    else if (item.search) {
      const form = document.getElementById("op-palette-search") as HTMLFormElement | null;
      if (!form) return;
      (form.elements.namedItem("q") as HTMLInputElement).value = item.search;
      form.requestSubmit();
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, select, [contenteditable]");
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openPalette();
        return;
      }
      if (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        openPalette();
      }
      if (event.key === "Escape") {
        closePalette();
        setAjustesOpen(false);
        setNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (paletteOpen) input.current?.focus();
  }, [paletteOpen]);

  const closeNav = () => {
    setNavOpen(false);
    setAjustesOpen(false);
  };
  const inAjustes = ajustes.some((item) => isActive(pathname, item));

  return (
    <div
      className={`op-proto orbyn-panel admin-console operator-shell erp-shell op-shell${collapsed ? " collapsed" : ""}${navOpen ? " nav-open" : ""}`}
    >
      <a href="#conteudo" className="admin-skip-link">
        Pular para o conteúdo
      </a>
      <div className="shell">
        <aside className="sidebar" id="sidebar" aria-label="Menu principal">
          <div className="brand">
            <div className="brand-mark">C</div>
            <div>
              <div className="brand-name">CredCompras</div>
              <div className="brand-sub">Painel do Operador</div>
            </div>
          </div>
          <nav className="nav" aria-label="Telas do painel">
            {groups.map((group) => {
              const visible: ProtoNavItem[] = [];
              const folded: ProtoNavItem[] = [];
              for (const item of group.items)
                (item.more && !expanded[item.more] && !isActive(pathname, item) ? folded : visible).push(item);
              const activeGroup = group.items.some((item) => isActive(pathname, item));
              const groupOpen = activeGroup || !closedGroups[group.group];
              return (
                <div className="nav-group" key={group.group}>
                  <button
                    type="button"
                    className="nav-group-label nav-group-toggle"
                    aria-expanded={groupOpen}
                    onClick={() => !activeGroup && setClosedGroups((state) => ({ ...state, [group.group]: groupOpen }))}
                  >
                    {group.group}
                    <Icon name={groupOpen ? "chevD" : "chevR"} size={12} />
                  </button>
                  {groupOpen && (
                    <>
                      {visible.map((item) => (
                        <NavItem key={item.id} item={item} pathname={pathname} counts={counts} onNavigate={closeNav} />
                      ))}
                      {folded.length > 0 && (
                        <button
                          type="button"
                          className="nav-item nav-more-toggle"
                          onClick={() => setExpanded((state) => ({ ...state, [folded[0].more!]: true }))}
                        >
                          <Icon name="chevD" size={15} />
                          <span className="lbl">Mais ({folded.length})</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </nav>
          <div className="sidebar-foot">
            {ajustesOpen && (
              <div className="ajustes-pop" role="menu" aria-label="Ajustes">
                <div className="ajustes-pop-label">Ajustes</div>
                {ajustes.map((item) => (
                  <NavItem key={item.id} item={item} pathname={pathname} counts={counts} onNavigate={closeNav} />
                ))}
              </div>
            )}
            <button
              type="button"
              className={`nav-item ajustes-toggle${inAjustes ? " active" : ""}`}
              aria-expanded={ajustesOpen}
              aria-haspopup="true"
              title="Ajustes"
              onClick={() => setAjustesOpen((open) => !open)}
            >
              <Icon name="gear" />
              <span className="lbl">Ajustes</span>
              <span className="ajustes-chev">
                <Icon name="chevD" size={14} />
              </span>
            </button>
            <div className="foot-user">
              <div className="avatar" title={`${userName} · online`}>
                {initials}
              </div>
              <div className="who">
                <b title={userName}>{userName}</b>
                <span>{roleLabel}</span>
              </div>
              <form action={signOut}>
                <button type="submit" className="icon-btn" aria-label="Sair" title="Sair">
                  <Icon name="logout" size={16} />
                </button>
              </form>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setCollapsed(!collapsed)}
                aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
                title="Recolher / expandir menu"
              >
                <Icon name={collapsed ? "chevR" : "chevL"} size={16} />
              </button>
            </div>
          </div>
        </aside>
        <div className="main">
          <header className="topbar">
            <nav className="crumb" aria-label="Você está em">
              <span className="crumb-root">{crumbGroup}</span>
              <Icon name="chevR" size={14} />
              <span className="crumb-current">{crumbLabel}</span>
            </nav>
            <button
              type="button"
              className="search-trigger topbar-search"
              onClick={(event) => openPalette(event.currentTarget)}
              aria-label="Buscar no sistema (Ctrl+K)"
            >
              <Icon name="search" size={16} />
              Buscar no sistema<span className="kbd">Ctrl</span>
              <span className="kbd">K</span>
            </button>
            <Link className="icon-btn topbar-icon bell-wrap" href="/operador/notificacoes" aria-label="Avisos para você" title="Avisos">
              <Icon name="bell" size={19} />
              <Suspense fallback={null}>
                <BellCount unread={unread} />
              </Suspense>
            </Link>
            <Link className="icon-btn topbar-icon" href="/operador/ajuda" aria-label="Ajuda" title="Ajuda">
              <Icon name="help" size={19} />
            </Link>
            <Link
              className="topbar-avatar"
              href="/operador/conta"
              title={`${userName} · ${roleLabel}`}
              aria-label={`${userName}, ${roleLabel}`}
            >
              {initials}
            </Link>
          </header>
          <div className="mobilebar">
            <button type="button" className="icon-btn" onClick={() => setNavOpen((open) => !open)} aria-label="Abrir menu">
              <Icon name="layers" size={19} />
            </button>
            <b>CredCompras</b>
            <span style={{ color: "var(--orbyn-muted)", fontSize: 12.5 }}>Painel do Operador</span>
            <span style={{ flex: 1 }} />
            <Link className="icon-btn bell-wrap" href="/operador/notificacoes" aria-label="Avisos para você">
              <Icon name="bell" size={19} />
              <Suspense fallback={null}>
                <BellCount unread={unread} />
              </Suspense>
            </Link>
            <button
              type="button"
              className="icon-btn"
              onClick={(event) => openPalette(event.currentTarget)}
              aria-label="Buscar no sistema (Ctrl+K)"
            >
              <Icon name="search" size={19} />
            </button>
          </div>
          <main className="content" id="conteudo" tabIndex={-1}>
            {sibling && sibling.tabs.length > 1 && (
              <nav className="tabs op-siblings" aria-label={sibling.label}>
                {sibling.tabs.map((tab) => (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    className={`tab${currentTab?.href === tab.href ? " active" : ""}`}
                    aria-current={currentTab?.href === tab.href ? "page" : undefined}
                  >
                    {tab.label}
                  </Link>
                ))}
              </nav>
            )}
            {children}
          </main>
        </div>
      </div>
      {navOpen && <div className="overlay open" onClick={closeNav} />}

      <div
        className={`palette-overlay${paletteOpen ? " open" : ""}`}
        onClick={(event) => {
          if (event.target === event.currentTarget) closePalette();
        }}
      >
        <div className="palette" role="dialog" aria-modal="true" aria-label="Busca rápida">
          <div className="p-search">
            <Icon name="search" size={18} />
            <input
              ref={input}
              id="palette-input"
              type="text"
              placeholder="Buscar tela, cliente, CPF, loja, protocolo ou ação…"
              autoComplete="off"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelected(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setSelected((index) => Math.min(flat.length - 1, index + 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setSelected((index) => Math.max(0, index - 1));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  run(flat[selected]);
                }
              }}
            />
          </div>
          <div className="palette-results">
            {flat.length === 0 ? (
              <div className="empty" style={{ padding: 28 }}>
                <h3>Nada encontrado</h3>
                <p>Tente o nome de um cliente, uma loja, um protocolo ou uma tela.</p>
              </div>
            ) : (
              paletteGroups.map(([label, items]) => (
                <div key={label}>
                  <div className="p-group">{label}</div>
                  {items.map((item) => {
                    const index = flat.indexOf(item);
                    return (
                      <button
                        type="button"
                        key={`${label}-${item.title}`}
                        className={`p-item${index === selected ? " sel" : ""}`}
                        onMouseEnter={() => setSelected(index)}
                        onClick={() => run(item)}
                      >
                        <span className="p-ico">
                          <Icon name={item.icon} size={16} />
                        </span>
                        <span className="p-main">
                          <b>{item.title}</b>
                          <span>{item.sub}</span>
                        </span>
                        {index === selected && <span className="kbd">Enter</span>}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
          <div className="palette-foot">
            <span>
              <span className="kbd">↑</span> <span className="kbd">↓</span> navegar
            </span>
            <span>
              <span className="kbd">Enter</span> abrir
            </span>
            <span>
              <span className="kbd">Esc</span> fechar
            </span>
          </div>
        </div>
      </div>
      <form id="op-palette-search" hidden {...(demo ? { action: "/operador/busca", method: "get" as const } : { action: submitSearch })}>
        {!demo && <input type="hidden" name="to" value="/operador/busca" />}
        <input type="hidden" name="q" />
      </form>
    </div>
  );
}
