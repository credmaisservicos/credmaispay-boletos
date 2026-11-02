import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { PreviewStrip } from "@/components/preview-strip";
import { ConnectionNotice } from "@/components/store/connection-notice";
import { requireStore } from "@/lib/store/context";
import { loadPlatformNotice } from "@/lib/notice";

export default async function StoreLayout({ children }: { children: ReactNode }) {
  const { storeName, membership, blocked, client } = await requireStore(true);
  const notice = await loadPlatformNotice(client);
  return <AppShell area="store" storeName={storeName} role={membership.role} staffProfile={"staff_profile" in membership ? membership.staff_profile ?? null : null} blocked={blocked} notice={notice}>
    <PreviewStrip area="store" />
    <ConnectionNotice />
    {children}
  </AppShell>;
}
