import { OperatorDeadlineAlerts } from "@/components/operator/deadline-alerts";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { PreviewStrip } from "@/components/preview-strip";
import { MfaGate } from "@/components/shell/mfa-gate";
import { loadPlatformNotice } from "@/lib/notice";
import { requireOperator } from "@/lib/operator/context";
import { loadOperatorCounts } from "@/lib/nav-counts";
import "@/styles/operador-wave.css";
import "@/styles/operator-bento.css";
import "@/styles/operator-motion.css";

export default async function OperatorLayout({ children }: { children: ReactNode }) {
  const context = await requireOperator();
  const mfaEnabled = "mfaEnabled" in context ? context.mfaEnabled : true;
  const operatorRole = "membership" in context ? context.membership.operator_role ?? "admin" : "admin";
  const counts = loadOperatorCounts(context.client, context.user.id).catch(() => ({}));
  const [notice, { data: mfaRequired }] = await Promise.all([
    loadPlatformNotice(context.client),
    context.client.rpc("operator_mfa_required"),
  ]);
  return <AppShell area="operator" navigationScope={context.user.id} role="operator" operatorRole={operatorRole} notice={notice} counts={counts}>
    <PreviewStrip area="operator" />
    {!mfaEnabled && !mfaRequired && <div className="info-banner !mx-[22px] !mt-3 !mb-0" role="status">Sua conta de operador ainda não usa verificação em duas etapas. <a href="/operador/conta" className="font-bold underline">Ativar agora</a></div>}
    <MfaGate required={mfaRequired === true}><OperatorDeadlineAlerts />{children}</MfaGate>
  </AppShell>;
}
