import Link from "next/link";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import { signOut } from "@/app/actions/auth";
import { OpShell } from "@/components/op/op-shell";
import { FeedbackPop } from "@/components/erp/feedback-pop";
import { ButtonColors } from "@/components/erp/button-colors";
import { InlineModals } from "@/components/erp/inline-modals";
import { Suspense } from "react";
import { AdminPreviewNotice } from "@/components/operator/admin-preview-notice";
import { AdminDeadlineNotice } from "@/components/operator/admin-deadline-notice";
import { RegisterServiceWorker } from "@/components/register-service-worker";
import { loadPlatformNotice } from "@/lib/notice";
import { loadOperatorAccess, requireOperator } from "@/lib/operator/context";
import { OPERATOR_FUNCTION_HOME, OPERATOR_FUNCTION_LABELS } from "@/lib/operator/function-roles";
import { loadOperatorCounts } from "@/lib/nav-counts";
import { operatorCan } from "@/lib/operator/permissions";
import { operatorNavigation } from "@/lib/operator/navigation";
import { operatorScreens, protoNavigation } from "@/lib/operator/proto-nav";
import "@/styles/operador-wave.css";
import "@/styles/operator-bento.css";
import "@/styles/operator-motion.css";
import "@/styles/shadcn.css";
import "@/styles/operator-typography.css";
import "@/styles/operator-admin-v2.css";
import "@/styles/erp.css";
import "@/styles/operator-theme.css";
import "@/styles/op-proto.css";
import "@/styles/op-proto-app.css";

// The operator panel uses Inter, as in the "Painel do Operador" prototype.
const text = Inter({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-op", display: "swap" });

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
  const { groups, ajustes } = protoNavigation(operatorRole);
  const screens = operatorScreens(operatorRole);
  // Sibling screens of one job (tabs above the page), from the same role filter as the menu.
  const siblings = operatorNavigation(operatorRole).flatMap((group) => group.items)
    .map((item) => ({ label: item.label, tabs: item.tabs.filter((tab) => !tab.contextual).map(({ href, label }) => ({ href, label })) }))
    .filter((item) => item.tabs.length > 1);
  const unread = (async () => (await context.client.from("user_notifications").select("id", { count: "exact", head: true }).eq("user_id", context.user.id).is("read_at", null).is("archived_at", null)).count ?? 0)().catch(() => 0);
  const roleLabel = ({ admin: "Administrador", analyst: "Analista de crédito", finance: "Financeiro", support: "Atendimento", operator: "Operador" } as Record<string, string>)[operatorRole ?? ""] ?? "Operador";
  const membership = context.membership as { display_name?: string | null } | null;
  const userName = membership?.display_name || roleLabel;
  return <div className={text.variable} style={{ display: "contents" }}><OpShell groups={groups} ajustes={ajustes} screens={screens} siblings={siblings} counts={counts} unread={unread} userName={userName} roleLabel={roleLabel}>
    <RegisterServiceWorker area="panel" />
    {notice && <div className="admin-notice" role="status">{notice}</div>}
    <AdminPreviewNotice />
    <AdminDeadlineNotice />
    {children}
    <Suspense fallback={null}><FeedbackPop /></Suspense><InlineModals /><ButtonColors />
  </OpShell></div>;
}
