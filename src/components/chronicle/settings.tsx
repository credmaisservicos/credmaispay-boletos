"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Building2, FileText, KeyRound, Link2, UsersRound, Wallet } from "lucide-react";
import { PageHeader } from "./page-header";

const sections = {
  "Sua conta": {
    "/loja/conta": KeyRound,
    "/loja/notificacoes/preferencias": Bell,
  },
  "Unidade": {
    "/loja/perfil": Building2,
    "/loja/equipe": UsersRound,
    "/loja/repasses/conta": Wallet,
    "/loja/contratos": FileText,
    "/loja/integracoes": Link2,
  },
};

export function isSettingsPath(path: string) {
  return Object.values(sections).some(group => Object.hasOwn(group, path));
}

// Adapted from Chronicle v3 kit/settings/settings-layout.tsx (ShadcnStore, MIT).
export function SettingsFrame({ tabs, current, children }: {
  tabs: { href: string; label: string; badge?: ReactNode }[];
  current: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const groups = Object.entries(sections).map(([label, entries]) => ({
    label,
    items: Object.entries(entries).flatMap(([href, Icon]) => {
      const tab = tabs.find(item => item.href === href);
      return tab ? [{ ...tab, Icon }] : [];
    }),
  })).filter(group => group.items.length > 0);

  return <div className="chronicle-page chronicle-settings">
    <PageHeader title="Configurações" description="Gerencie sua conta, suas preferências e os dados da unidade." />
    <div className={groups.length ? "settings-grid" : "settings-content"}>
      {groups.length > 0 && <>
        <nav className="settings-nav" aria-label="Seções de configurações">
          {groups.map(group => <div key={group.label}>
            <span>{group.label}</span>
            {group.items.map(({ href, label, Icon, badge }) => <Link key={href} href={href} aria-current={href === current ? "page" : undefined}><Icon size={16} aria-hidden /><span>{label}</span>{badge}</Link>)}
          </div>)}
        </nav>
        <label className="settings-selector">Seção de configurações
          <select value={current} onChange={(event) => router.push(event.currentTarget.value)}>
            {groups.map(group => <optgroup key={group.label} label={group.label}>
              {group.items.map(({ href, label }) => <option key={href} value={href}>{label}</option>)}
            </optgroup>)}
          </select>
        </label>
      </>}
      <div className="settings-content">{children}</div>
    </div>
  </div>;
}
