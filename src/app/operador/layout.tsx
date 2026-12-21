import Link from "next/link";
import type { Metadata } from "next";
import { Lexend, Public_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { signOut } from "@/app/actions/auth";
import { AdminShell, type AdminNavGroup } from "@/components/operator/admin-shell";
import { AdminDisplayPreferences } from "@/components/operator/admin-display-preferences";
import { AdminPreviewNotice } from "@/components/operator/admin-preview-notice";
import { AdminDeadlineNotice } from "@/components/operator/admin-deadline-notice";
import { RegisterServiceWorker } from "@/components/register-service-worker";
import { loadPlatformNotice } from "@/lib/notice";
import { loadOperatorAccess, requireOperator } from "@/lib/operator/context";
import { OPERATOR_FUNCTION_HOME, OPERATOR_FUNCTION_LABELS } from "@/lib/operator/function-roles";
import { loadOperatorCounts } from "@/lib/nav-counts";
import { operatorCan } from "@/lib/operator/permissions";
import { operatorNavigation } from "@/lib/operator/navigation";
import "@/styles/operador-wave.css";
import "@/styles/operator-bento.css";
import "@/styles/operator-motion.css";
import "@/styles/shadcn.css";
import "@/styles/operator-typography.css";
import "@/styles/operator-admin-v2.css";
import "@/styles/erp.css";
import "@/styles/operator-shell.css";

const display = Lexend({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-admin-display", display: "swap" });
const text = Public_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-admin-text", display: "swap" });

export const metadata: Metadata = {
  title: "CredCompras · Administração",
  applicationName: "CredCompras",
  icons: { icon: "/brand/credcompras.ico" },
};

export default async function OperatorLayout({ children }: { children: ReactNode }) {
  const access = await loadOperatorAccess();
  if (access?.operatorFunction) return <>
    <header className="operator-function-header"><Link className="a2-button is-secondary" href={OPERATOR_FUNCTION_HOME}>{OPERATOR_FUNCTION_LABELS[access.operatorFunction]}</Link>
      <form action={signOut}><button className="a2-button is-secondary" type="submit">Sair</button></form>
    </header>
    <main>{children}</main>
  </>;
  const context = await requireOperator();
  const operatorRole = context.membership?.operator_role;
  const counts = loadOperatorCounts(context.client, context.user.id, operatorRole === "admin", operatorCan(operatorRole, "credit")).catch(() => ({}));
  const notice = await loadPlatformNotice(context.client, context.membership);
  const groups: AdminNavGroup[] = operatorNavigation(operatorRole).map((group) => ({
    ...group,
    items: group.items.map(({ icon: Icon, ...item }) => ({ ...item, icon: <Icon size={16} aria-hidden="true" /> })),
  }));
  const roleLabel = ({ admin: "Administrador", analyst: "Analista de crédito", finance: "Financeiro", support: "Atendimento", operator: "Operador" } as Record<string, string>)[operatorRole ?? ""] ?? "Operador";
  return <div className={`${display.variable} ${text.variable}`} style={{ display: "contents" }}><AdminShell groups={groups} roleLabel={roleLabel} notice={notice} counts={counts} tools={<AdminDisplayPreferences />}>
    <RegisterServiceWorker area="panel" />
    <AdminPreviewNotice />
    <AdminDeadlineNotice />
    {children}
  </AdminShell></div>;
}
