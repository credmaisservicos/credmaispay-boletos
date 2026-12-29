"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, type ComponentProps } from "react";
import type { OpShell } from "@/components/op/op-shell";
import { Icon } from "@/components/op/icon";
import { CommandPalette } from "@/components/shell/command-palette";
import { PendingFeedback } from "@/components/pending-feedback";
import { OrbynPanelShell } from "./panel-shell";

function BellCount({ unread }: { unread: Promise<number> }) {
  const count = use(unread);
  return count > 0 ? <span className="ob-bell-count">{count > 99 ? "99+" : count}</span> : null;
}

export function OrbynOperatorShell({ children, groups, ajustes, screens, siblings, counts, unread, userName, roleLabel }: ComponentProps<typeof OpShell>) {
  const pathname = usePathname();
  const entries = [...groups.map(group => ({ label: group.group, items: group.items })), { label: "Configurações", items: ajustes }]
    .filter(group => group.items.length)
    .map(group => ({ ...group, items: group.items.map(item => ({ ...item, icon: <Icon name={item.icon} /> })) }));
  const ownTabs = ["/operador/caixa", "/operador/fila", "/operador/cobranca-hoje", "/operador/vencidas", "/operador/cobrancas", "/operador/atendimentos", "/operador/financeiro", "/operador/contratos", "/operador/lojas"];
  const sibling = ownTabs.includes(pathname) ? undefined : siblings.find(entry => entry.tabs.some(tab => tab.href === pathname));
  const palette = [...entries.flatMap(group => group.items.map(item => ({ href: item.href, label: item.label, group: group.label }))), ...screens]
    .filter((item, i, all) => all.findIndex(entry => entry.href === item.href) === i);
  return <OrbynPanelShell area="operator" groups={entries} homeHref="/operador" accountHref="/operador/conta" userName={userName} roleLabel={roleLabel} counts={counts}
    mobileHrefs={["/operador/caixa", "/operador/fila", "/operador/financeiro"]}
    tools={<CommandPalette area="operator" entries={palette} label="Buscar…" />}
    notificationBadge={<Suspense fallback={null}><BellCount unread={unread} /></Suspense>}
    tabs={sibling && <nav className="ob-section-tabs" aria-label={sibling.label}>{sibling.tabs.map(tab => <Link href={tab.href} key={tab.href} aria-current={pathname === tab.href ? "page" : undefined}>{tab.label}</Link>)}</nav>}>
    <PendingFeedback />{children}
  </OrbynPanelShell>;
}
