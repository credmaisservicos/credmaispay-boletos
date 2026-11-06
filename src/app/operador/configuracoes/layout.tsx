import type { ReactNode } from "react";
import Link from "next/link";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { SettingsNavigation } from "./settings-navigation";
import "./settings.css";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const { membership } = await requireOperator();
  const canAdmin = operatorCan(membership.operator_role ?? "admin", "admin");
  return <div className="page-content settings-workspace">
    <div className="settings-breadcrumb"><span>Sistema</span><span aria-hidden="true">/</span><Link href={canAdmin ? "/operador/configuracoes" : "/operador/configuracoes/feriados"}>Configurações</Link></div>
    <div className="settings-workspace-grid">
      <SettingsNavigation canAdmin={canAdmin} />
      <div className="settings-content">{children}</div>
    </div>
  </div>;
}
