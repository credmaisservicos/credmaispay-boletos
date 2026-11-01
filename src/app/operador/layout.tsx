import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { PreviewStrip } from "@/components/preview-strip";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorLayout({ children }: { children: ReactNode }) {
  const context = await requireOperator();
  const mfaEnabled = "mfaEnabled" in context ? context.mfaEnabled : true;
  const operatorRole = "membership" in context ? context.membership.operator_role ?? "admin" : "admin";
  return <AppShell area="operator" role="operator" operatorRole={operatorRole}>
    <PreviewStrip area="operator" />
    {!mfaEnabled && <div className="info-banner mx-4 mt-3" role="status">Sua conta de operador ainda não usa verificação em duas etapas. <a href="/operador/conta" className="font-bold underline">Ativar agora</a></div>}
    {children}
  </AppShell>;
}
