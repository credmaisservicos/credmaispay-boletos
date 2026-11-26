import { OperatorDeadlineAlerts } from "@/components/operator/deadline-alerts";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { PreviewStrip } from "@/components/preview-strip";
import { loadPlatformNotice } from "@/lib/notice";
import { requireOperator } from "@/lib/operator/context";
import { loadOperatorCounts } from "@/lib/nav-counts";
import "@/styles/operador-wave.css";
import "@/styles/operator-bento.css";
import "@/styles/operator-motion.css";

export default async function OperatorLayout({ children }: { children: ReactNode }) {
  const context = await requireOperator();
  const operatorRole = "membership" in context ? context.membership.operator_role ?? "admin" : "admin";
  const counts = loadOperatorCounts(context.client, context.user.id).catch(() => ({}));
  const notice = await loadPlatformNotice(context.client);
  return <AppShell area="operator" navigationScope={context.user.id} role="operator" operatorRole={operatorRole} notice={notice} counts={counts}>
    <PreviewStrip area="operator" />
    <OperatorDeadlineAlerts />
    {children}
  </AppShell>;
}
