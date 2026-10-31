import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { PreviewStrip } from "@/components/preview-strip";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorLayout({ children }: { children: ReactNode }) {
  await requireOperator();
  return <AppShell area="operator" role="operator">
    <PreviewStrip area="operator" />
    {children}
  </AppShell>;
}
