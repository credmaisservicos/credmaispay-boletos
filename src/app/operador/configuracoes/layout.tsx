import type { ReactNode } from "react";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { SettingsNavigation } from "./settings-navigation";
import { SettingsSidebar } from "./settings-sidebar";
import { loadSettingsSummaries } from "./settings-summary";
import { SettingsFormsGuard } from "@/components/operator/settings-form";
import "./settings.css";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const { client, membership, user } = await requireOperator();
  const canAdmin = operatorCan(membership.operator_role, "admin");
  if (!canAdmin) return <div className="page-content settings-workspace">
    <SettingsNavigation canAdmin={false} />
    <SettingsFormsGuard owner={user.id}>{children}</SettingsFormsGuard>
  </div>;
  return <div className="page-content settings-workspace settings-shell">
    <SettingsNavigation canAdmin withMenu />
    <SettingsSidebar summaries={await loadSettingsSummaries(client)} />
    <div className="settings-main"><SettingsFormsGuard owner={user.id}>{children}</SettingsFormsGuard></div>
  </div>;
}
