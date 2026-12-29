import "server-only";

import type { ReactNode } from "react";
import type { ShellNavGroup } from "@/components/shell/app-shell-client";
import { OrbynStoreShell as AppShellClient } from "@/components/orbyn/store-shell";
import type { NavCounts } from "@/lib/nav-counts";
import { operatorHomeHref, operatorNavigation } from "@/lib/operator/navigation";
import { operatorCan } from "@/lib/operator/permissions";
import { storeHelpNavigation, storeNavigation } from "@/lib/store/navigation";
import { storeCan, type StaffPermissions } from "@/lib/store/permissions";

const ROLE_LABELS = { operator: "Operador", store_admin: "Responsável da loja", store_staff: "Funcionário da loja", field_agent: "Equipe de rua" } as const;

function renderGroup(group: ReturnType<typeof operatorNavigation>[number], mobileHrefs: string[]): ShellNavGroup {
  return { ...group, items: group.items.map(({ icon: Icon, ...item }) => ({
    ...item, icon: <Icon size={16} />, mobileIcon: mobileHrefs.includes(item.href) ? <Icon size={20} /> : undefined,
  })) };
}

export function AppShell({ children, area, storeName, storeId, role, staffProfile = null, staffPermissions = null, blocked = false, operatorRole, notice, counts, unitSwitcher, networkAdmin = false, navigationScope, storeTour, operatorTools }: {
  children: ReactNode;
  area: "operator" | "store";
  storeName?: string;
  storeId?: string;
  role?: keyof typeof ROLE_LABELS;
  staffProfile?: string | null;
  staffPermissions?: StaffPermissions | null;
  blocked?: boolean;
  operatorRole?: string | null;
  notice?: string | null;
  counts?: Promise<NavCounts>;
  unitSwitcher?: ReactNode;
  networkAdmin?: boolean;
  navigationScope?: string;
  storeTour?: ReactNode;
  operatorTools?: ReactNode;
}) {
  const isStore = area === "store";
  const member = { role: role ?? "store_staff", staff_profile: staffProfile, staff_permissions: staffPermissions };
  const groups = isStore ? storeNavigation(member, { blocked, multiUnit: Boolean(unitSwitcher), networkAdmin }) : operatorNavigation(operatorRole);
  const canFinance = operatorCan(operatorRole, "finance");
  const canReview = operatorCan(operatorRole, "credit");
  const mobileHrefs = blocked ? ["/loja/mensalidade", "/loja/suporte"]
    : isStore ? ["/loja", "/loja/solicitacoes", "/loja/clientes"].filter(href => groups.some(group => group.items.some(item => item.href === href)))
    : canFinance && !canReview ? ["/operador/conciliacao", "/operador/cobranca-hoje", "/operador/caixa"]
    : canFinance ? ["/operador/caixa", "/operador/fila", "/operador/conciliacao"]
    : ["/operador/fila", "/operador/caixa", "/operador/cobranca-hoje"];
  const navigationKey = !blocked && navigationScope ? `cmp-nav:${area}:${navigationScope}:${isStore ? `${role}:${staffProfile}` : operatorRole}` : "";

  return <AppShellClient area={area} storeName={storeName} blocked={blocked} notice={notice} counts={counts}
    roleLabel={ROLE_LABELS[role ?? (isStore ? "store_staff" : "operator")]}
    homeHref={isStore ? "/loja" : operatorHomeHref(operatorRole)} groups={groups.map(group => renderGroup(group, mobileHrefs))}
    helpGroup={isStore && !blocked ? renderGroup(storeHelpNavigation(member), []) : null} mobileHrefs={mobileHrefs}
    realtimeStoreId={isStore && !blocked && storeCan(member, "propostas_ler") ? storeId : undefined}
    navigationKey={navigationKey} topbarTools={isStore ? unitSwitcher : operatorTools} storeTour={isStore && !blocked ? storeTour : undefined}>
    {children}
  </AppShellClient>;
}
