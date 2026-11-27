import { OperatorDeadlineAlerts } from "@/components/operator/deadline-alerts";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { RegisterServiceWorker } from "@/components/register-service-worker";
import { PreviewStrip } from "@/components/preview-strip";
import { loadPlatformNotice } from "@/lib/notice";
import { requireOperator } from "@/lib/operator/context";
import { loadOperatorCounts } from "@/lib/nav-counts";
import "@/styles/operador-wave.css";
import "@/styles/operator-bento.css";
import "@/styles/operator-motion.css";

export default async function OperatorLayout({ children }: { children: ReactNode }) {
  const context = await requireOperator();
  const operatorRole = context.membership?.operator_role;
  const counts = loadOperatorCounts(context.client, context.user.id, operatorRole === "admin").catch(() => ({}));
  const notice = await loadPlatformNotice(context.client);
  return <AppShell area="operator" navigationScope={context.user.id} role="operator" operatorRole={operatorRole} notice={notice} counts={counts}>
    <RegisterServiceWorker area="panel" />
    <PreviewStrip area="operator" />
    <OperatorDeadlineAlerts />
    {children}
  </AppShell>;
}
