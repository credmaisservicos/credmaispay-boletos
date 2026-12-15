import { OperatorDeadlineAlerts } from "@/components/operator/deadline-alerts";
import Link from "next/link";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { signOut } from "@/app/actions/auth";
import { InstallApp } from "@/app/cliente/install-app";
import { AppShell } from "@/components/app-shell";
import { TopbarTools } from "@/components/shell/topbar-tools";
import { RegisterServiceWorker } from "@/components/register-service-worker";
import { PreviewStrip } from "@/components/preview-strip";
import { loadPlatformNotice } from "@/lib/notice";
import { loadOperatorAccess, requireOperator } from "@/lib/operator/context";
import { OPERATOR_FUNCTION_HOME, OPERATOR_FUNCTION_LABELS } from "@/lib/operator/function-roles";
import { loadOperatorCounts } from "@/lib/nav-counts";
import { operatorCan } from "@/lib/operator/permissions";
import "@/styles/operador-wave.css";
import "@/styles/operator-bento.css";
import "@/styles/operator-motion.css";
import "@/styles/shadcn.css";
import "@/styles/operator-typography.css";

export const metadata: Metadata = {
  title: "CredMaisPay Boletos",
  applicationName: "CredMaisPay Boletos",
  icons: { icon: "/favicon.ico" },
};

export default async function OperatorLayout({ children }: { children: ReactNode }) {
  const access = await loadOperatorAccess();
  if (access?.operatorFunction) return <>
    <header className="page-content ob-hello"><Link className="ob-chip" href={OPERATOR_FUNCTION_HOME}>{OPERATOR_FUNCTION_LABELS[access.operatorFunction]}</Link>
      <form action={signOut}><button className="ob-btn" type="submit">Sair</button></form>
    </header>
    <main>{children}</main>
  </>;
  const context = await requireOperator();
  const operatorRole = context.membership?.operator_role;
  const counts = loadOperatorCounts(context.client, context.user.id, operatorRole === "admin", operatorCan(operatorRole, "credit")).catch(() => ({}));
  const notice = await loadPlatformNotice(context.client, context.membership);
  return <AppShell area="operator" navigationScope={context.user.id} role="operator" operatorRole={operatorRole} notice={notice} counts={counts}
    operatorTools={<><InstallApp variant="compact" /><TopbarTools /></>}>
    <RegisterServiceWorker area="panel" />
    <PreviewStrip area="operator" />
    <OperatorDeadlineAlerts />
    {children}
  </AppShell>;
}
