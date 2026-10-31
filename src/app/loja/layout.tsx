import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { PreviewStrip } from "@/components/preview-strip";
import { requireStore } from "@/lib/store/context";

export default async function StoreLayout({ children }: { children: ReactNode }) {
  const { storeName, membership, blocked } = await requireStore(true);
  return <AppShell area="store" storeName={storeName} role={membership.role} blocked={blocked}>
    <PreviewStrip area="store" />
    {children}
  </AppShell>;
}
